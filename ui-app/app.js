const stageNames = ["identity", "intent", "offers", "guardrails", "authorization", "x402", "payout", "reputation"];
const stageNav = document.getElementById("stages");
const runButton = document.getElementById("run");
const headline = document.getElementById("headline");
const summary = document.getElementById("summary");
const evidence = document.getElementById("evidence");
let scenario = "success";
let result = null;

function renderStages() {
  stageNav.innerHTML = "";
  stageNames.forEach((name, index) => {
    const stage = result?.stages?.find((item) => item.id === name);
    const button = document.createElement("button");
    button.className = `stage ${stage?.status ?? "waiting"}`;
    button.innerHTML = `<span>${String(index + 1).padStart(2, "0")}</span><strong>${name}</strong><em>${stage?.status ?? "waiting"}</em>`;
    button.addEventListener("click", () => showStage(index));
    stageNav.appendChild(button);
  });
}

function showStage(index) {
  const stage = result?.stages?.[index];
  document.getElementById("detail-number").textContent = String(index + 1).padStart(2, "0");
  document.getElementById("detail-id").textContent = stageNames[index].toUpperCase();
  document.getElementById("detail-title").textContent = stage?.title ?? stageNames[index];
  document.getElementById("detail-copy").textContent = stage?.detail ?? "Waiting for this stage.";
  evidence.textContent = JSON.stringify(stage?.evidence ?? {}, null, 2);
  [...stageNav.children].forEach((node, position) => node.classList.toggle("selected", position === index));
}

document.querySelectorAll("[data-scenario]").forEach((button) => {
  button.addEventListener("click", () => {
    scenario = button.dataset.scenario;
    document.querySelectorAll("[data-scenario]").forEach((item) => item.classList.toggle("active", item === button));
    headline.textContent = scenario === "success" ? "Human-first purchase" : "Reward cannot override budget";
  });
});

runButton.addEventListener("click", async () => {
  runButton.disabled = true;
  runButton.textContent = "Running…";
  try {
    const response = await fetch("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error ?? `HTTP ${response.status}`);
    result = data;
    headline.textContent = data.status === "COMPLETED" ? "Transaction completed" : "Transaction stopped safely";
    summary.innerHTML = `<div><span>Status</span><strong>${data.status}</strong></div><div><span>Receipt</span><strong>${data.receiptHash ? `${data.receiptHash.slice(0, 10)}…` : "Not created"}</strong></div><div><span>Run</span><strong>${data.runId.slice(0, 10)}…</strong></div>`;
    renderStages();
    const focusIndex = data.stages.findIndex((stage) => stage.status !== "complete");
    showStage(focusIndex === -1 ? 7 : focusIndex);
  } catch (error) {
    headline.textContent = "Run failed";
    evidence.textContent = String(error);
  } finally {
    runButton.disabled = false;
    runButton.textContent = "Run transaction";
  }
});

renderStages();
showStage(0);