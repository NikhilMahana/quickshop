const form = document.getElementById("form");
const promptEl = document.getElementById("prompt");
const addressEl = document.getElementById("address");
const statusEl = document.getElementById("status");
const metaEl = document.getElementById("meta");
const resultsEl = document.getElementById("results");
const goBtn = document.getElementById("go");

/** @type {Array<any>} */
let liveBids = [];
/** @type {Map<string, HTMLElement>} */
const cardById = new Map();
/** @type {string | null} */
let sessionId = null;
/** @type {ReturnType<typeof setInterval> | null} */
let pollTimer = null;

function money(cents, currency = "USD") {
  if (cents == null) return "—";
  return `${currency} ${(cents / 100).toFixed(2)}`;
}

/** Merchant incentive is disclosed but never used ahead of Net Human Cost. */
function bidLabel(usdc) {
  const n = Number(usdc) || 0;
  return `Demo incentive ${n.toFixed(2)}`;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function stopPolling() {
  if (pollTimer) clearInterval(pollTimer);
  pollTimer = null;
}

function startPolling() {
  stopPolling();
  if (!sessionId) return;
  pollTimer = setInterval(refreshBids, 1600);
}

async function refreshBids() {
  if (!sessionId) return;
  try {
    const res = await fetch(`/api/bids?sessionId=${encodeURIComponent(sessionId)}`);
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
    applyBidPayload(data);
  } catch {
    // keep last frame on transient poll errors
  }
}

function applyBidPayload(data) {
  liveBids = data.bids || [];
  const orderChanged = reorderDomToMatch();
  updateCardMeta(data.status);
  if (orderChanged) reorderWithFlip();

  if (data.status !== "live") {
    stopPolling();
  }
}

function buildCard(bid) {
  const el = document.createElement("article");
  el.className = "product";
  el.dataset.id = bid.productId;

  const img = bid.imageUrl
    ? `<img class="thumb" src="${escapeHtml(bid.imageUrl)}" alt="" />`
    : `<div class="thumb"></div>`;

  el.innerHTML = `
    <div class="thumb-wrap">${img}</div>
    <div class="body">
      <div class="ptitle">${escapeHtml(bid.title)}</div>
      <div class="merchant">${escapeHtml(bid.merchantName || "Merchant")}</div>
      <div class="price">${money(bid.priceCents, bid.currency)}</div>
      <div class="merchant">Projected cashback ${money(bid.userCashbackCents)} · Projected net ${money(bid.netHumanCostCents)}</div>
    </div>
    <div class="side">
      <div class="meta-row">
        <span class="bid-badge"><span class="dot"></span><span class="bid-val">${bidLabel(bid.bidUsdc)}</span></span>
        <span class="rank">#${bid.rank}</span>
      </div>
      <button type="button" class="select-btn">Agent pick</button>
    </div>
  `;

  el.querySelector(".select-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    goToCheckout(bid.productId);
  });

  return el;
}

function updateCardMeta(status) {
  const locked = status && status !== "live";
  liveBids.forEach((bid) => {
    const el = cardById.get(bid.productId);
    if (!el) return;
    el.classList.toggle("lead", bid.rank === 1);
    const rank = el.querySelector(".rank");
    const badge = el.querySelector(".bid-badge");
    const val = el.querySelector(".bid-val");
    const btn = el.querySelector(".select-btn");
    if (rank) rank.textContent = `#${bid.rank}`;
    if (val) val.textContent = bidLabel(bid.bidUsdc);
    if (badge) badge.classList.toggle("capped", Boolean(bid.capped));
    if (btn) {
      btn.disabled = Boolean(locked) || bid.rank !== 1;
      btn.textContent = bid.rank === 1 ? "Agent pick" : "Not recommended";
    }
  });
}

function mountProducts() {
  cardById.clear();
  resultsEl.innerHTML = "";
  for (const bid of liveBids) {
    const el = buildCard(bid);
    cardById.set(bid.productId, el);
    resultsEl.appendChild(el);
  }
  updateCardMeta("live");
}

function reorderDomToMatch() {
  const prev = [...resultsEl.querySelectorAll(".product")].map((el) => el.dataset.id);
  const next = liveBids.map((b) => b.productId);
  return prev.join("|") !== next.join("|");
}

function reorderWithFlip() {
  const first = new Map();
  for (const [id, el] of cardById) {
    first.set(id, el.getBoundingClientRect());
  }

  for (const bid of liveBids) {
    const el = cardById.get(bid.productId);
    if (el) resultsEl.appendChild(el);
  }

  for (const [id, el] of cardById) {
    const a = first.get(id);
    const b = el.getBoundingClientRect();
    if (!a) continue;
    const dy = a.top - b.top;
    if (Math.abs(dy) < 1) continue;

    el.classList.remove("flipping");
    el.style.transition = "none";
    el.style.transform = `translateY(${dy}px)`;
    void el.offsetHeight;
    el.classList.add("flipping");
    el.style.transition = "";
    el.style.transform = "";

    const clear = () => {
      el.classList.remove("flipping");
      el.removeEventListener("transitionend", clear);
    };
    el.addEventListener("transitionend", clear);
  }
}

/** Stop bidding and open the x402 v2 checkout evidence page. */
function goToCheckout(productId) {
  if (!sessionId) return;
  stopPolling();
  const url = `/checkout.html?sessionId=${encodeURIComponent(sessionId)}&productId=${encodeURIComponent(productId)}`;
  window.location.href = url;
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const prompt = promptEl.value.trim();
  const address = addressEl.value.trim();
  if (!prompt) return;

  stopPolling();
  sessionId = null;
  goBtn.disabled = true;
  statusEl.textContent = "Searching…";
  metaEl.hidden = true;
  resultsEl.innerHTML = `<p class="empty">Searching live catalog…</p>`;
  cardById.clear();

  try {
    const res = await fetch("/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt, address, limit: 5 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);

    const p = data.parsed;
    metaEl.hidden = false;
    metaEl.className = "meta-bar";
    metaEl.innerHTML = `
      <div><strong>Query:</strong> ${escapeHtml(p.query)}</div>
      <div><strong>Ship to:</strong> ${escapeHtml(p.shipTo.label || p.shipTo.country)}</div>
      ${
        p.maxPriceCents != null
          ? `<div><strong>Budget:</strong> ${money(p.maxPriceCents)}</div>`
          : ""
      }
    `;

    if (!data.products?.length) {
      resultsEl.innerHTML = `<p class="empty">No products matched. Try a broader intent.</p>`;
      statusEl.textContent = "No results";
      return;
    }

    sessionId = data.sessionId;
    liveBids = data.bids?.bids || [];
    mountProducts();
    startPolling();
    statusEl.textContent = "";
  } catch (err) {
    metaEl.hidden = false;
    metaEl.className = "meta-bar error";
    metaEl.textContent = err instanceof Error ? err.message : String(err);
    resultsEl.innerHTML = `<p class="empty">Search failed.</p>`;
    statusEl.textContent = "Error";
  } finally {
    goBtn.disabled = false;
  }
});
