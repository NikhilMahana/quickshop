const ROLE_ORDER = ["agent", "merchant1", "merchant2", "merchant3", "merchant4"];

const SHORT = {
  agent: "Wa1",
  merchant1: "Wm1",
  merchant2: "Wm2",
  merchant3: "Wm3",
  merchant4: "Wm4",
};

let data = null;
let selected = "agent";

async function load() {
  const res = await fetch("/profiles.json", { cache: "no-store" });
  if (!res.ok) throw new Error("Failed to load profiles — run npm run phase3 -- bootstrap");
  data = await res.json();
  renderMeta();
  renderRail();
  renderDetail();
}

function renderMeta() {
  const el = document.getElementById("network-meta");
  el.innerHTML = [
    `Monad ${data.caip2}`,
    `Identity ${shortAddr(data.identityRegistry)}`,
    `Updated ${fmtTime(data.updatedAt)}`,
  ].join("<br />");
}

function shortAddr(a) {
  if (!a) return "—";
  return `${a.slice(0, 6)}…${a.slice(-4)}`;
}

function fmtTime(iso) {
  if (!iso) return "—";
  return new Date(iso).toLocaleString();
}

function profilesSorted() {
  return [...(data.profiles ?? [])].sort(
    (a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role),
  );
}

function renderRail() {
  const rail = document.getElementById("wallet-rail");
  rail.innerHTML = "";
  for (const p of profilesSorted()) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `wallet-item${p.role === selected ? " active" : ""}`;
    btn.innerHTML = `
      <span class="wl">${SHORT[p.role] ?? p.label}</span>
      <span class="badge ${p.agentId != null ? "on" : ""}">${
        p.agentId != null ? `#${p.agentId}` : "—"
      }</span>
      <span class="wa">${shortAddr(p.walletAddress)}</span>
    `;
    btn.addEventListener("click", () => {
      selected = p.role;
      renderRail();
      renderDetail();
    });
    rail.appendChild(btn);
  }
}

function explorerAddr(a) {
  return `https://testnet.monadvision.com/address/${a}`;
}

function explorerTx(h) {
  return `https://testnet.monadvision.com/tx/${h}`;
}

function scan8004(id) {
  return `https://testnet.8004scan.io/agents/monad-testnet/${id}`;
}

function renderDetail() {
  const root = document.getElementById("detail");
  const p = profilesSorted().find((x) => x.role === selected);
  if (!p) {
    root.innerHTML = `<p class="empty">No profile. Run <code>npm run phase3 -- bootstrap</code>.</p>`;
    return;
  }

  const caps = (p.capabilities ?? [])
    .map((c) => `<span class="cap">${escapeHtml(c)}</span>`)
    .join("");

  const history = (p.historyRefs ?? [])
    .map((h) => {
      const isOut = String(h.title || "").toLowerCase().startsWith("sent");
      const amtClass = h.amountUsdc == null ? "" : isOut ? "out" : "in";
      const amt =
        h.amountUsdc == null
          ? ""
          : `${isOut ? "−" : "+"}${escapeHtml(h.amountUsdc)} USDC`;
      return `
      <div class="tx">
        <span class="tx-kind">${escapeHtml(h.kind)}</span>
        <div>
          <div class="tx-title">${escapeHtml(h.title)}</div>
          <div class="tx-meta">
            ${escapeHtml(fmtTime(h.timestamp))}
            ${
              h.txHash
                ? ` · <a href="${explorerTx(h.txHash)}" target="_blank" rel="noreferrer">${shortAddr(h.txHash)}</a>`
                : ""
            }
          </div>
        </div>
        <span class="tx-amt ${amtClass}">${amt}</span>
      </div>`;
    })
    .join("");

  const icon = SHORT[p.role]?.slice(0, 2) ?? "A";

  root.innerHTML = `
    <div class="detail-head">
      <div style="display:flex;gap:10px;align-items:flex-start;min-width:0">
        <div class="panel-icon ${p.agentId != null ? "live" : ""}">${icon}</div>
        <div>
          <div class="detail-title">${escapeHtml(p.name)}</div>
          <p class="detail-desc">${escapeHtml(p.description)}</p>
        </div>
      </div>
      <div class="pills">
        <span class="pill">${SHORT[p.role]}</span>
        <span class="pill ${p.agentId != null ? "live" : ""}">${
          p.agentId != null ? `ERC-8004 #${p.agentId}` : "unregistered"
        }</span>
      </div>
    </div>

    <div class="detail-body">
      <div class="section-label">Identity</div>
      <div class="kv">
        <div class="kv-row">
          <span class="kv-label">wallet</span>
          <span class="kv-val"><a href="${explorerAddr(p.walletAddress)}" target="_blank" rel="noreferrer">${p.walletAddress}</a></span>
        </div>
        <div class="kv-row">
          <span class="kv-label">agent id</span>
          <span class="kv-val">${
            p.agentId != null
              ? `<a href="${scan8004(p.agentId)}" target="_blank" rel="noreferrer">#${p.agentId}</a>`
              : "—"
          }</span>
        </div>
        <div class="kv-row">
          <span class="kv-label">register tx</span>
          <span class="kv-val">${
            p.registerTxHash
              ? `<a href="${explorerTx(p.registerTxHash)}" target="_blank" rel="noreferrer">${p.registerTxHash}</a>`
              : "—"
          }</span>
        </div>
        <div class="kv-row">
          <span class="kv-label">registered</span>
          <span class="kv-val">${escapeHtml(fmtTime(p.registeredAt))}</span>
        </div>
      </div>

      <div class="section-label">Capabilities</div>
      <div class="caps">${caps || `<span class="cap">none</span>`}</div>

      <div class="section-label">History · ${(p.historyRefs ?? []).length}</div>
      ${
        history
          ? `<div class="history">${history}</div>`
          : `<p class="empty" style="padding:16px 0;text-align:left">No history yet.</p>`
      }
    </div>
  `;
}

function escapeHtml(s) {
  return String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

load().catch((err) => {
  document.getElementById("detail").innerHTML =
    `<p class="empty">${escapeHtml(err.message)}</p>`;
});
