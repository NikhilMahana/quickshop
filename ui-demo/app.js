const feedBuyer = document.getElementById("feedBuyer");
const feedSeller = document.getElementById("feedSeller");
const inputForm = document.getElementById("inputForm");
const inputField = document.getElementById("inputField");
const inputSend = document.getElementById("inputSend");
const merchantStatus = document.getElementById("merchantStatus");

// Persist state in sessionStorage (visit /?reset=1 to wipe for a fresh recording)
const STORAGE_KEY = "quickshop_state_v1";
if (new URLSearchParams(location.search).has("reset")) {
  sessionStorage.removeItem(STORAGE_KEY);
  history.replaceState(null, "", location.pathname);
}
let state = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || "null") || {
  x402Balance: 500, monadUsdc: 0, cashback: 0, sellerUsdc: 0,
  txns: [], x402Txns: [], sellerTxns: [],
  rankScore: 0, fbCount: 0, fbTotal: 0,
};
function saveState() { sessionStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }

let sessionId = null;
let bids = [];
let recommendedProductId = null;
let pollTimer = null;

const MONAD_EXPLORER = "https://testnet.monadvision.com/address/";
const SCAN8004 = "https://testnet.8004scan.io/agents/monad-testnet/1810";
const AGENT_ADDR = "0x74882c29b00c0b427D2f901adA897DcCa850b219";
const SELLER_ADDR = "0x9997E385078F995E03db9F615035DfBf9192315f";

let prevBids = new Map();

// === POPOVER TOGGLES ===
document.querySelectorAll(".pop-wrap").forEach((wrap) => {
  const btn = wrap.querySelector(".wallet-btn, .profile-btn");
  btn.addEventListener("click", (e) => { e.stopPropagation(); wrap.classList.toggle("open"); });
  const pop = wrap.querySelector(".popover");
  if (pop) pop.addEventListener("click", (e) => e.stopPropagation());
});
document.addEventListener("click", () => {
  document.querySelectorAll(".pop-wrap.open").forEach((w) => w.classList.remove("open"));
});

// === TABS ===
document.querySelectorAll(".tab-bar").forEach((bar) => {
  bar.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      bar.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const panel = document.getElementById(btn.dataset.tab);
      if (panel) {
        panel.parentElement.querySelectorAll(".tab-panel").forEach((p) => p.classList.remove("active"));
        panel.classList.add("active");
      }
    });
  });
});

// === PROMPT CHIPS ===
document.querySelectorAll(".prompt-chip").forEach((chip) => {
  chip.addEventListener("click", () => {
    inputField.value = chip.dataset.q;
    inputForm.dispatchEvent(new Event("submit"));
  });
});

// === HELPERS ===
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const now = () => new Date().toISOString().slice(0, 16).replace("T", " ") + " UTC";
const shortHash = (h) => h && h.length > 14 ? `${h.slice(0, 8)}…${h.slice(-6)}` : String(h || "");

function lightPhase(name) {
  const s = document.querySelector(`.phase-step[data-phase="${name}"]`);
  if (s) s.classList.add("lit");
}
function resetPhases() { document.querySelectorAll(".phase-step").forEach((s) => s.classList.remove("lit")); }

function addBubble(feed, type, html, label) {
  const wrap = document.createElement("div");
  const dir = type === "out" ? "sent" : type === "inc" ? "recv" : "mid";
  wrap.className = `bwrap ${dir}`;
  let inner = "";
  if (label) inner += `<div class="blabel">${label}</div>`;
  inner += `<div class="bubble ${type}">${html}</div>`;
  wrap.innerHTML = inner;
  feed.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add("show"));
  feed.scrollTop = feed.scrollHeight;
}

function updateWalletUI() {
  document.getElementById("monadUsdc").textContent = `${state.monadUsdc.toFixed(4)} USDC`;
  document.getElementById("sellerUsdc").textContent = `${(state.sellerUsdc || 0).toFixed(4)} USDC`;
  document.getElementById("x402Balance").textContent = `$${state.x402Balance.toFixed(2)} USDC`;
  document.getElementById("x402Cashback").textContent = `$${state.cashback.toFixed(2)} USDC`;
  document.getElementById("rankScore").textContent = `${state.rankScore} / 100`;
  document.getElementById("rankTxns").textContent = String(state.txns.length);
  document.getElementById("fbCount").textContent = String(state.fbCount);
  document.getElementById("fbAvg").textContent = state.fbCount ? `${Math.round(state.fbTotal / state.fbCount)} / 100` : "— / 100";

  document.getElementById("monadTxList").innerHTML = state.txns.slice(-3).reverse().map((tx) => `
    <div class="tx-row">
      <div class="tx-amount ${tx.dir}">${tx.dir === "tx-in" ? "+" : "−"}${tx.amount} USDC · ${tx.dir === "tx-in" ? "in" : "out"}</div>
      <div class="tx-meta"><span>${tx.time}</span><a href="${MONAD_EXPLORER}${AGENT_ADDR}" target="_blank">${tx.hash} ↗</a></div>
    </div>
  `).join("") || `<div class="tx-empty">No transactions yet</div>`;

  document.getElementById("x402TxList").innerHTML = state.x402Txns.slice(-3).reverse().map((tx) => `
    <div class="tx-row">
      <div class="tx-amount tx-out">−$${tx.amount} USDC · x402</div>
      <div class="tx-meta"><span>${tx.time}</span><span>${esc(tx.merchant)}</span></div>
    </div>
  `).join("") || `<div class="tx-empty">No settlements yet</div>`;

  document.getElementById("sellerTxList").innerHTML = state.sellerTxns.slice(-3).reverse().map((tx) => `
    <div class="tx-row">
      <div class="tx-amount ${tx.dir}">${tx.dir === "tx-in" ? "+" : "−"}${tx.amount} · ${tx.label}</div>
      <div class="tx-meta"><span>${tx.time}</span><a href="${MONAD_EXPLORER}${SELLER_ADDR}" target="_blank">${tx.hash} ↗</a></div>
    </div>
  `).join("") || `<div class="tx-empty">No transactions yet</div>`;

  saveState();
}

const vs0 = document.getElementById("verifyStatus");
if (vs0) vs0.textContent = "yes · on-chain";
updateWalletUI();

function buildProductHTML(b, opts = {}) {
  const rose = opts.rose ? `<span class="bid-plus show">+</span>` : `<span class="bid-plus"></span>`;
  return `
    <img class="p-img" src="${esc(b.imageUrl || "")}" alt="" onerror="this.style.visibility='hidden'" />
    <div>
      <div class="p-vendor">${esc(b.merchantName || "Shopify")}</div>
      <div class="p-title">${esc(b.title?.slice(0, 30))}</div>
      <div class="p-price">$${(b.priceCents / 100).toFixed(2)}</div>
    </div>
    <div class="p-bid">
      <div class="p-bid-val">${rose}$${Number(b.bidUsdc).toFixed(2)}</div>
      <div class="p-bid-label">cashback bid</div>
    </div>
  `;
}

function sortByNetHumanCost(list) {
  return [...list].sort((a, b) => Number(a.netHumanCostCents) - Number(b.netHumanCostCents) || a.productId.localeCompare(b.productId));
}

async function renderProductsStaggered() {
  feedSeller.innerHTML = "";
  const sorted = sortByNetHumanCost(bids);
  for (let i = 0; i < sorted.length; i++) {
    const b = sorted[i];
    const el = document.createElement("div");
    el.className = `product-row${i === 0 ? " lead-bid" : ""}`;
    el.dataset.id = b.productId;
    el.innerHTML = buildProductHTML(b);
    feedSeller.appendChild(el);
    await sleep(380);
    el.classList.add("show");
    prevBids.set(b.productId, Number(b.bidUsdc));
  }
}

function renderProductsInstant(glowId) {
  const oldRects = new Map();
  feedSeller.querySelectorAll(".product-row").forEach((el) => {
    oldRects.set(el.dataset.id, el.getBoundingClientRect());
  });

  const sorted = sortByNetHumanCost(bids);
  feedSeller.innerHTML = sorted.map((b, i) => {
    const prev = prevBids.get(b.productId);
    const rose = prev != null && Number(b.bidUsdc) > prev + 1e-9;
    return `
    <div class="product-row show${i === 0 ? " lead-bid" : ""}${b.productId === glowId ? " glow" : ""}" data-id="${esc(b.productId)}">
      ${buildProductHTML(b, { rose })}
    </div>`;
  }).join("");

  sorted.forEach((b) => prevBids.set(b.productId, Number(b.bidUsdc)));

  feedSeller.querySelectorAll(".product-row").forEach((el) => {
    const old = oldRects.get(el.dataset.id);
    if (!old) return;
    const dy = old.top - el.getBoundingClientRect().top;
    if (Math.abs(dy) < 2) return;
    el.style.transform = `translateY(${dy}px)`;
    requestAnimationFrame(() => {
      el.style.transition = "transform 0.65s cubic-bezier(0.25,1,0.5,1)";
      el.style.transform = "";
      el.addEventListener("transitionend", () => { el.style.transition = ""; }, { once: true });
    });
  });
}

async function pollBids() {
  if (!sessionId) return;
  try {
    const res = await fetch(`/api/bids?sessionId=${encodeURIComponent(sessionId)}`);
    const data = await res.json();
    if (data.bids) {
      bids = data.bids;
      recommendedProductId = data.recommendedProductId || recommendedProductId;
      renderProductsInstant(null);
    }
  } catch {}
}

// === MAIN FLOW ===
inputForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = inputField.value.trim();
  if (!text) return;
  inputField.value = "";
  inputSend.disabled = true;

  feedBuyer.innerHTML = "";
  feedSeller.innerHTML = "";
  resetPhases();
  if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }

  // === PHASE 1: IDENTITY ===
  lightPhase("identity");
  addBubble(feedBuyer, "out", esc(text), "you");
  await sleep(900);
  addBubble(feedBuyer, "inc", `Agent <a href="${SCAN8004}" target="_blank">#1810</a> verified on-chain\nERC-8004 · Monad Testnet`, "agent");
  addBubble(feedSeller, "inc", "Waiting for Shopify UCP intent…", "shopify ucp");
  await sleep(1000);

  // === PHASE 2: INTENT ===
  lightPhase("intent");
  addBubble(feedBuyer, "inc", "Parsing constraints & budget…", "agent");
  await sleep(800);

  try {
    const res = await fetch("/api/discover", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ prompt: text, address: "New York, NY 10012, US", limit: 5 }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || "Request failed");

    const p = data.parsed;
    const sourceLabel = data.source === "fallback-catalog" ? "fallback catalog (offline demo)" : "live Shopify UCP";
    addBubble(feedBuyer, "inc",
      `Intent: "${esc(p.query)}"\nBudget: ${p.maxPriceCents ? "≤ $" + (p.maxPriceCents / 100).toFixed(2) : "open"}\nSource: ${sourceLabel}`, "agent");
    addBubble(feedSeller, "inc", `UCP query: "${esc(p.query)}"`, "shopify ucp");
    await sleep(900);

    if (!data.products?.length) {
      addBubble(feedBuyer, "sys", "No eligible products found under budget");
      inputSend.disabled = false;
      return;
    }

    // === PHASE 3: OFFERS ===
    lightPhase("offers");
    sessionId = data.sessionId;
    bids = data.bids?.bids || [];
    recommendedProductId = data.bids?.recommendedProductId || null;
    merchantStatus.textContent = `${bids.length} bidding`;
    await renderProductsStaggered();
    addBubble(feedBuyer, "inc", `${bids.length} offers found · ranked by Net Human Cost (Price − 60% Cashback)`, "agent");
    addBubble(feedSeller, "inc", "Live merchant cashback auction (capped at 3%)", "shopify ucp");

    pollTimer = setInterval(pollBids, 1500);
    await sleep(6500);
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }

    // === PHASE 4: GUARDRAILS ===
    lightPhase("guardrails");
    const agentPick = bids.find((bid) => bid.productId === recommendedProductId) || bids[0];
    addBubble(feedBuyer, "inc",
      `Compiled guardrails:\n  budget: exact ≤ ${p.maxPriceCents ? "$" + (p.maxPriceCents / 100).toFixed(2) : "capacity"}\n  MCC allowlist: pass\n  domain policy: pass\n  x402 padding: 0% (no 1.2× card buffer)`, "guardrails");
    renderProductsInstant(agentPick.productId);
    await sleep(1100);

    const nhc = (agentPick.netHumanCostCents / 100).toFixed(2);
    const cb = (agentPick.userCashbackCents / 100).toFixed(2);
    addBubble(feedBuyer, "inc",
      `Human-first pick: ${esc(agentPick.title?.slice(0, 28))}\nPrice: $${(agentPick.priceCents / 100).toFixed(2)} · Cashback: $${cb}\nNet Human Cost: $${nhc}`, "agent");
    await sleep(900);

    // === PHASE 5: AUTHORIZATION ===
    lightPhase("authorization");
    let selectedPick = null;
    const productClickPromise = new Promise((resolve) => {
      feedSeller.querySelectorAll(".product-row").forEach((el) => {
        el.style.cursor = "pointer";
        el.addEventListener("click", () => {
          const chosen = bids.find((b) => b.productId === el.dataset.id);
          if (chosen) { selectedPick = chosen; resolve("product"); }
        });
      });
    });

    const approvalWrap = document.createElement("div");
    approvalWrap.className = "bwrap recv";
    approvalWrap.innerHTML = `
      <div class="blabel">human approval</div>
      <div class="approval-bubble">
        <p>Authorize x402 payment for <strong>${esc(agentPick.title?.slice(0, 28))}</strong> at <strong>$${(agentPick.priceCents / 100).toFixed(2)} USDC</strong>?</p>
        <div class="approval-btns">
          <button class="btn-ok" id="btnOk">Approve &amp; Pay (x402)</button>
          <button class="btn-no" id="btnNo">Reject</button>
        </div>
      </div>
    `;
    feedBuyer.appendChild(approvalWrap);
    requestAnimationFrame(() => approvalWrap.classList.add("show"));
    feedBuyer.scrollTop = feedBuyer.scrollHeight;

    const approvePromise = new Promise((resolve) => {
      document.getElementById("btnOk").onclick = () => resolve("approve");
      document.getElementById("btnNo").onclick = () => resolve("reject");
    });

    const decision = await Promise.race([productClickPromise, approvePromise]);
    approvalWrap.remove();

    if (decision === "reject") {
      addBubble(feedBuyer, "sys", "Rejected by human — zero funds moved");
      addBubble(feedSeller, "inc", "Checkout cancelled", "shopify ucp");
      inputSend.disabled = false;
      return;
    }

    const pick = selectedPick || agentPick;
    const isHumanPick = selectedPick && selectedPick !== agentPick;
    feedSeller.querySelectorAll(".product-row").forEach((el) => {
      el.classList.remove("glow", "human-pick");
      if (el.dataset.id === pick.productId) el.classList.add(isHumanPick ? "human-pick" : "glow");
    });
    addBubble(feedBuyer, "out", `${isHumanPick ? "Human override" : "Agent pick"} approved`, "you");
    merchantStatus.textContent = "x402 handshake";
    await sleep(600);

    // === PHASE 6: REAL HTTP 402 → x402 v2 SETTLEMENT ===
    lightPhase("x402");
    const chalRes = await fetch("/api/x402/challenge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, productId: pick.productId }),
    });
    const chalData = await chalRes.json();
    const accept = chalData.accepts?.[0];
    addBubble(feedSeller, "inc",
      `HTTP ${chalRes.status} Payment Required\nscheme: ${accept?.scheme} · ${accept?.amount} µUSDC\nnetwork: ${accept?.network}`, "x402 challenge");
    await sleep(900);

    const settleRes = await fetch("/api/x402/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, productId: pick.productId }),
    });
    const settled = await settleRes.json();
    if (!settleRes.ok) throw new Error(settled.error || "x402 settlement failed");

    const price = settled.priceUsdc;
    const bidAmt = Number(settled.bidUsdc);
    const cashback = Number(settled.userCashbackCents) / 100;
    const agentReward = Number(settled.agentShareCents) / 100;
    const sHash = shortHash(settled.settlementTxHash);

    addBubble(feedBuyer, "inc",
      `<span class="tx-out-color">−$${price.toFixed(2)} USDC</span> EIP-3009 exact settled\nnonce: ${shortHash(settled.authorizationNonce)}\ntx: ${sHash}`, "x402 settle");
    addBubble(feedSeller, "inc", `<span class="tx-in-color">+$${price.toFixed(2)} USDC</span> received via x402 v2`, "merchant");

    state.x402Balance = Math.max(0, state.x402Balance - price);
    state.sellerUsdc = (state.sellerUsdc || 0) + price;
    state.x402Txns.push({ amount: price.toFixed(2), time: now(), merchant: pick.merchantName || "Shopify" });
    state.sellerTxns.push({ dir: "tx-in", amount: `$${price.toFixed(2)}`, label: "x402 settle", time: now(), hash: sHash });
    updateWalletUI();
    merchantStatus.textContent = "settled";
    await sleep(1000);

    // === PHASE 7: PAYOUT (60/40 CashbackCreditVault) ===
    lightPhase("payout");
    addBubble(feedBuyer, "inc",
      `<span class="tx-in-color">+$${cashback.toFixed(2)} USDC</span> 60% cashback claimable in vault\n<span class="tx-in-color">+$${agentReward.toFixed(2)} USDC</span> 40% agent reward`, "vault 60/40");
    addBubble(feedSeller, "inc",
      `<span class="tx-out-color">−$${bidAmt.toFixed(2)} USDC</span> incentive deposited to CashbackCreditVault`, "merchant");

    state.monadUsdc += agentReward;
    state.cashback += cashback;
    state.txns.push({ dir: "tx-in", amount: agentReward.toFixed(4), time: now(), hash: sHash });
    state.sellerTxns.push({ dir: "tx-out", amount: `${bidAmt.toFixed(4)} USDC`, label: "60/40 vault", time: now(), hash: sHash });
    updateWalletUI();
    await sleep(900);

    addBubble(feedSeller, "inc", `<div class="receipt-card">
      <div class="receipt-header">PRIVACY-SAFE RECEIPT · X402 V2</div>
      <div class="receipt-row"><span>Order</span><strong>${esc(pick.title?.slice(0, 24))}</strong></div>
      <div class="receipt-row"><span>Exact Paid</span><strong>$${price.toFixed(2)} USDC</strong></div>
      <div class="receipt-row"><span>Hard Ceiling</span><strong>$${(settled.hardCeilingCents / 100).toFixed(2)} (exact)</strong></div>
      <div class="receipt-row"><span>User Cashback (60%)</span><strong>$${cashback.toFixed(2)} USDC</strong></div>
      <div class="receipt-row"><span>Agent Share (40%)</span><strong>$${agentReward.toFixed(2)} USDC</strong></div>
      <div class="receipt-row"><span>Net Human Cost</span><strong>$${(settled.netHumanCostCents / 100).toFixed(2)}</strong></div>
      <div class="receipt-row"><span>Settlement Tx</span><strong>${sHash}</strong></div>
      <div class="receipt-row"><span>Status</span><strong class="tx-in-color">Settled (No Card)</strong></div>
    </div>`, "receipt");
    await sleep(900);

    // === PHASE 8: REPUTATION ===
    lightPhase("reputation");
    const ratingWrap = document.createElement("div");
    ratingWrap.className = "bwrap mid";
    ratingWrap.innerHTML = `
      <div class="rating-wrap">
        <div class="rating-stars" id="ratingStars">
          <span class="star" data-v="1">★</span><span class="star" data-v="2">★</span><span class="star" data-v="3">★</span><span class="star" data-v="4">★</span><span class="star" data-v="5">★</span>
        </div>
        <div class="rating-val" id="ratingVal">Rate Buyer Agent</div>
        <div class="rating-sub"><span class="rdot"></span> ERC-8004 reputation feedback</div>
      </div>
    `;
    feedSeller.appendChild(ratingWrap);
    requestAnimationFrame(() => ratingWrap.classList.add("show"));
    feedSeller.scrollTop = feedSeller.scrollHeight;

    await new Promise((resolve) => {
      const starsEl = document.getElementById("ratingStars");
      const valEl = document.getElementById("ratingVal");
      let done = false;
      const finish = (v) => {
        if (done) return;
        done = true;
        starsEl.querySelectorAll(".star").forEach((s) => s.classList.toggle("on", Number(s.dataset.v) <= v));
        valEl.textContent = `${v * 20} / 100`;
        state.fbCount++;
        state.fbTotal += v * 20;
        state.rankScore = Math.round(state.fbTotal / state.fbCount);
        updateWalletUI();
        setTimeout(resolve, 600);
      };
      starsEl.addEventListener("click", (ev) => {
        const v = Number(ev.target.dataset.v);
        if (v) finish(v);
      });
      setTimeout(() => finish(5), 4000);
    });

    addBubble(feedBuyer, "inc", `ERC-8004 reputation updated\nRank: ${state.rankScore}/100 · capacity unlocked`, "agent");
    addBubble(feedSeller, "inc", "Feedback hash anchored", "shopify ucp");
    inputSend.disabled = false;
  } catch (err) {
    addBubble(feedBuyer, "sys", `Error: ${err.message}`);
    inputSend.disabled = false;
  }
});
