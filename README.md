# QuickShop

**Human-first autonomous commerce using Shopify UCP, direct x402 v2 settlement with deterministic guardrails, on-chain USDC cashback, and ERC-8004 reputation on Monad.**

---

## Core Product Rule

The agent works for the human, not the highest bidder:

```text
Net Human Cost = Effective Spend − Confirmed Cashback Returned to the Human
```

Merchant attention bids are capped at **3%** of item price and split strictly **60% user cashback / 40% agent reward** in conserved integer units. Eligible offers rank by lowest Net Human Cost before relevance or agent earnings.

---

## Quick Start

```bash
npm run demo     # Unified split-screen demo → http://localhost:5176
npm run app      # 8-stage transaction workspace (success & hard denial) → http://localhost:5175
npm run ui       # ERC-8004 agent identity profile viewer → http://localhost:5173
```

### Verification & Builds

```bash
npm run typecheck         # TypeScript strict check
npm run cashback:compile  # Compile CashbackCreditVault.sol v2 (solc 0.8.30)
npm test                  # Vitest suite (unit + integration)
node --import tsx --test src/**/*.test.ts tests/phase4/*.test.ts   # Full Node test suite
```

---

## Eight-Stage Fail-Closed Pipeline

```text
1. identity       → ERC-8004 NFT #1810 verified on Monad Testnet
2. intent         → Natural-language prompt parsed to query, shipping, and hard budget
3. offers         → Live Shopify UCP MCP search (+ offline fallback) & 60/40 cashback auction
4. guardrails     → Signed budget, MCC, and domain-policy compiler (exact ceiling, 0% padding)
5. authorization  → Reputation-gated delegated capacity ($100 / $250 / $500 tiers)
6. x402           → Real HTTP 402 challenge → exact EIP-3009 USDC authorization → settle
7. payout         → CashbackCreditVault splits bid: 60% claimable USDC / 40% agent share
8. reputation     → Privacy-safe receipt hash + ERC-8004 feedback updates future capacity
```

Any denial or failure at stage `k` blocks stages `k+1 … 8` immediately and prevents side effects.

---

## Why We Removed Rain Cards

| Property | Rain Virtual Cards (Legacy) | QuickShop (`x402 v2` Direct) |
|---|---|---|
| Ceiling enforcement | 1.2× auth buffer (`floor(H / 1.2)`) | **Exact integer micro-USDC** (0% padding) |
| Payment rail | Custodial card collateral + REST API | **HTTP `402` + EIP-3009** `TransferWithAuthorization` |
| Replay protection | API idempotency key | **Cryptographic 32-byte nonce** + time window |
| Cashback delivery | Cross-chain bridge / card top-up | **Non-custodial `claimCashback()`** or `applyCreditToX402()` |

---

## Demo Endpoints (`cli/serve-demo.ts`)

| Method | Path | Behavior |
|---|---|---|
| `POST` | `/api/discover` | Queries live Shopify UCP MCP (falls back cleanly if offline) & starts auction |
| `GET` | `/api/bids?sessionId=…` | Returns live merchant bids sorted by Net Human Cost |
| `POST` | `/api/x402/challenge` | Responds with real **HTTP `402 Payment Required`** + base64 `PAYMENT-REQUIRED` header |
| `POST` | `/api/x402/settle` | Enforces compiled guardrails & settles EIP-3009 USDC via local facilitator |
| `GET` | `/api/health` | Health & protocol metadata |

---

## Submission Deliverables

- **Technical Paper (2 pages):**
  - [paper/QuickShop_Final_Paper.pdf](paper/QuickShop_Final_Paper.pdf) — Print-ready submission PDF
  - [paper/QuickShop_Final_Paper.md](paper/QuickShop_Final_Paper.md) — Editable Markdown source
  - [paper/QuickShop_Final_Paper.html](paper/QuickShop_Final_Paper.html) — Print stylesheet source
- **Architecture & Demo Script:**
  - [docs/architecture.md](docs/architecture.md) — Migration from Rain to pure x402 v2
  - [docs/demo-script.md](docs/demo-script.md) — 3-minute YouTube / class demo script
- **Key Source Modules:**
  - `src/x402/` — HTTP 402 challenge builder, exact guardrail checker, EIP-3009 signer, local facilitator
  - `src/phases/phase4/` — Shopify UCP client, fallback catalog, Net Human Cost auction, x402 checkout
  - `src/phases/phase2/` — Multi-provider signed policy compiler
  - `src/orchestrator/` — 8-stage fail-closed orchestrator
  - `src/receipts/` & `src/reputation/` — Hash-chained privacy-safe receipts & ERC-8004 indexer
  - `src/capacity/` — Deterministic reputation-gated spending tiers
  - `contracts/CashbackCreditVault.sol` — Refactored v2 vault (non-custodial `claimCashback()` + `applyCreditToX402()`)
  - `ui-demo/` — Split-screen QuickShop buyer/merchant demo UI
  - `ui-app/` — 8-stage transaction inspection workspace

---

## Testnet Addresses (Monad Testnet · `eip155:10143`)

- **ERC-8004 Identity Registry:** `0x8004A818BFB912233c491871b3d84c89A494BD9e`
- **ERC-8004 Reputation Registry:** `0x8004B663056A597Dffe9eCcC1965A193B7388713`
- **Baseline `CommerceReceiptRegistry`:** `0x16710d3fc7b8ae28427b76a476641ff367283b19`
- **Baseline `AgentCapacityRegistry`:** `0xf9a01c8d1943f4f27307525901332f960477e8cd`
- **Refactored `CashbackCreditVault` v2:** Compiled locally (`artifacts/CashbackCreditVault.json`); redeploy with `npm run cashback:deploy` when funded on Monad Testnet.
