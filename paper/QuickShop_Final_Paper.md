# QuickShop: Human-First Agentic Commerce with Shopify UCP, Direct x402 v2 Settlement, and ERC-8004 Reputation

**Author:** Nikhil Mahana  
**Affiliation:** New York University (NYU)  
**Date:** December 2026

---

## Abstract

Autonomous AI shopping agents face two coupled problems: **(1) economic misalignment**, where merchant commissions or ad bids incentivize agents to pick costlier products over the buyer's interest, and **(2) payment-rail mismatch**, where legacy virtual credit cards (such as Rain scoped cards) force custodial collateral pools, card-network overhead, and imprecise authorization buffers (e.g., a 1.2× ceiling multiplier). We present **QuickShop**, an end-to-end human-first commerce agent that removes virtual credit cards entirely and unifies discovery, policy enforcement, exact stablecoin settlement, cashback distribution, and verifiable reputation. QuickShop discovers live inventory through **Shopify's Universal Commerce Protocol (UCP)** via MCP, ranks offers strictly by **Net Human Cost** using a conserved 60/40 merchant incentive split, enforces multi-provider signed guardrails before executing real **HTTP `402 Payment Required` (x402 v2)** settlements via **EIP-3009** `TransferWithAuthorization` in USDC on **Monad Testnet (`eip155:10143`)**, escrows cashback in a refactored non-custodial **`CashbackCreditVault.sol` v2** contract, and anchors privacy-safe outcome hashes to **ERC-8004** identity and reputation registries. Automated verification passes **99 of 99 tests** across 28 test suites/files with **zero TypeScript errors** and a clean `solc 0.8.39` compilation (`4,062` bytes).

---

## 1. Introduction & Motivation

As large-language-model agents transition from product discovery to autonomous checkout, existing payment rails leak trust and precision. In our earlier prototype (`midnightx402`), purchases executed through **Rain virtual scoped cards** while merchant incentives settled separately in USDC on Monad and user cashback required a cross-chain bridge or custodial card top-up. That hybrid design exposed three structural limitations:

1. **Imprecise Spending Ceilings:** Rain applies a **1.2× authorization ceiling** above submitted limits, forcing callers to compute `submitAmount = floor(H / 1.2)` to preserve a hard user budget `H`—introducing rounding drift and risking unintended over-authorization on sub-dollar items.
2. **Custodial & Reconciliation Friction:** Virtual cards require pre-funded collateral contracts, RSA/AES session decryption, REST idempotency keys, and an extra bridge/collateral step to turn on-chain cashback into spendable card balance.
3. **Closed Auditability:** Card processor statuses are opaque to third-party verifiers, preventing smart contracts or peer agents from independently verifying that a buyer agent respected its user's budget and settlement constraints.

**QuickShop** resolves all three limitations by replacing the card layer with **HTTP 402 / x402 v2**—resurrecting RFC 9110 §15.5.3—for exact-amount, cryptographically signed USDC settlement directly between buyer and merchant wallets.

---

## 2. System Architecture

QuickShop executes an **eight-stage, fail-closed pipeline** orchestrated idempotently by `intentId`. A denial or failure at any stage `k` marks all downstream stages `k+1 … 8` as `blocked` and prevents side effects:

```text
[1. Identity] -> [2. Intent] -> [3. Offers] -> [4. Guardrails]
      -> [5. Authorization] -> [6. x402 v2] -> [7. Payout] -> [8. Reputation]
```

| Dimension | Legacy (`midnightx402` + Rain) | QuickShop (Pure `x402 v2`) |
|---|---|---|
| Payment handshake | Card API collateral + PAN issuance | Real HTTP `402` (`PAYMENT-REQUIRED` header) |
| Settlement primitive | Custodial card auth & clearing | EIP-3009 `TransferWithAuthorization` (USDC) |
| Budget enforcement | `floor(H / 1.2)` padded ceiling | Exact integer µUSDC (`0%` padding) |
| Replay protection | Centralized REST idempotency key | Single-use 32-byte nonce + time window |
| Cashback delivery | Bridge / Rain collateral top-up | Non-custodial `claimCashback()` or `applyCreditToX402()` |
| Receipt schema | `receipt.rain.*` | `receipt.settlement.{ rail: "x402", x402Version: 2 }` |

### Discovery & Human-First Auction
Natural-language prompts are parsed into structured queries, shipping coordinates, and hard budgets (`parseDiscoveryIntent`), then dispatched to **Shopify UCP** (`search_catalog` over MCP JSON-RPC 2.0) with a deterministic schema-compatible offline fallback (`fallback-catalog.ts`) for resilient live demonstrations. Participating merchants bid up to **3%** of item price for attention. Each bid `B` (integer cents) splits deterministically with zero rounding leak:

$$C_{\text{user}} = \lfloor 0.60 \cdot B \rfloor, \qquad R_{\text{agent}} = B - C_{\text{user}}$$

Ranking strictly minimizes **Net Human Cost** before relevance or agent revenue:

$$\text{Net Human Cost} = \text{Effective Spend} - \text{Confirmed Cashback Returned}$$

Crucially, an unconfirmed, pending, or failed cashback payout contributes `$0` to Net Human Cost, and no merchant bid can override a hard user budget.

---

## 3. Core Mechanisms & Security Invariants

### 3.1 Multi-Provider Policy Compiler & Exact x402 Guardrails
Three independent policy agents (`budget`, `merchant-risk`, and `domain-policy`) emit signed decisions authenticated via HMAC with single-use replay protection (`DecisionAuthenticator`). `compilePolicy` computes the **minimum** cap, **earliest** expiry, and **strict intersection** of allowed Merchant Category Codes (MCCs), binding them to a SHA-256 `policyBundleHash`. Before signing any x402 payload, `assertX402Guardrails` enforces five exact preconditions: positive integer amount, `amountCents <= hardCeilingCents` (**zero 1.2× buffer**), `amountCents <= authorizedCapacityCents`, MCC allowlist membership, unexpired policy window, and unused 32-byte nonce.

### 3.2 Real HTTP 402 Handshake & EIP-3009 Settlement
Upon human approval, the merchant endpoint (`POST /api/x402/challenge`) returns HTTP status **`402 Payment Required`** with a base64-encoded `PAYMENT-REQUIRED` header specifying `x402Version: 2`, `scheme: "exact"`, CAIP-2 network `eip155:10143` (Monad Testnet), USDC asset address, recipient, and exact integer micro-USDC amount (`1 cent = 10,000 µUSDC`). The buyer agent signs an EIP-712 / EIP-3009 `TransferWithAuthorization` message; the facilitator verifies signature validity, exact amount, recipient, validity window, and nonce uniqueness before settling idempotently.

### 3.3 Refactored `CashbackCreditVault.sol` v2
We eliminated all Rain-coupled contract state (`consumedRainIntents`, `consumeForRain`, `RainCreditConsumed`) and refactored the vault around two direct on-chain redemption paths protected by `nonReentrant` guards and safe ERC-20 wrappers:
- **`claimCashback(recipient, amount, payoutIntentHash)`**: Non-custodial withdrawal letting buyers transfer confirmed USDC cashback directly to any wallet on Monad.
- **`applyCreditToX402(user, amount, x402IntentHash)`**: Single-use operator-verified credit consumption applied toward a future x402 order intent.

### 3.4 Privacy-Safe Receipts, ERC-8004, & Delegated Capacity
Every lifecycle event (`AUTHORIZED → SETTLED → REFUNDED | RECONCILIATION_REQUIRED`) creates a canonical, SHA-256 hash-chained receipt revision strictly rejecting unknown PII fields. `ReputationIndexer` aggregates objective basis-point metrics (settlement rate, refund rate, policy violations, unique counterparties) without double-counting revisions. These metrics feed `evaluateCapacity` (`$100 / $250 / $500` tiers with penalty caps and reconciliation freezes) and generate privacy-safe feedback URIs for **ERC-8004** (`agentId #1810` on Monad Testnet).

---

## 4. Implementation & Evaluation

QuickShop is implemented in TypeScript (Node.js 22, `viem`, `zod`, strict type checking) and Solidity (`solc 0.8.39`), with three web interfaces: the unified split-screen buyer/merchant demo (`:5176`), the 8-stage transaction workspace (`:5175`), and the ERC-8004 identity profile viewer (`:5173`).

| Verification Suite | Scope | Result |
|---|---|---|
| `npm run typecheck` | Full codebase (`tsc --noEmit`) | **0 errors** |
| `npm run cashback:compile` | `CashbackCreditVault.sol` v2 | **Compiled (4,062 B)** |
| `npm run test:unit` | 23 suites (x402, UCP, guardrails, vault, orchestrator, receipts, reputation, capacity, security, workspace) | **78 / 78 pass** |
| Vitest Phase 3 Suite | 5 files (ERC-8004 cards, history, store, UI server, CLI smoke) | **21 / 21 pass** |

Security hardening guarantees include strict JSON schema rejection of unknown fields (`400`), enforced `application/json` content types (`415`), bounded payload limits (`413`), path-traversal protection (`404`), CSP/no-sniff/no-referrer headers, and recursive response scrubbing against sensitive keys (`privateKey`, secrets).

---

## 5. Limitations, Related Work & Future Directions

**Limitations:** The unified demo uses an in-process deterministic x402 facilitator (`createLocalX402Facilitator`) and simulated merchant attention bids for safe, reproducible classroom evaluation without moving live funds; the refactored `CashbackCreditVault` v2 is compiled locally and ready for testnet redeployment alongside the already-deployed baseline `CommerceReceiptRegistry` (`0x1671…3b19`), `AgentCapacityRegistry` (`0xf9a0…e8cd`), and ERC-8004 agent `#1810`. Additionally, legacy token URI metadata for `#1810` retains the pre-migration capability tag until updated via ERC-8004 `setAgentURI`.

**Related Work & Positioning:** Compared to checkout-only handoff standards, **Shopify UCP** covers full-lifecycle catalog, inventory, and merchant-of-record semantics, while **x402 v2** fills the machine-to-machine settlement layer and **ERC-8004** supplies portable identity, reputation, and pluggable validation hooks. QuickShop synthesizes all three standards into a single human-aligned economic loop.

**Future Work:** (1) Wiring the live Monad x402 facilitator (`x402-facilitator.molandak.org`) with funded testnet/mainnet wallets; (2) updating ERC-8004 `#1810` metadata on-chain and adding zkML/TEE attestation hooks from ERC-8004's Validation Registry; and (3) extending cashback claims to cross-chain USDC transfers via Circle CCTP where buyers prefer settlement on Base or Ethereum L2s.

---

## References

1. R. Fielding, M. Nottingham, and J. Reschke, *HTTP Semantics — Section 15.5.3: 402 Payment Required*, IETF RFC 9110, June 2022. https://www.rfc-editor.org/rfc/rfc9110
2. x402 Foundation (formerly Coinbase), *x402 Protocol Specification (v2)*, GitHub, 2025–2026. https://github.com/x402-foundation/x402
3. P. J. Kim, K. Britz, and D. Knott, *ERC-3009: Transfer With Authorization*, Ethereum Improvement Proposals, 2020. https://eips.ethereum.org/EIPS/eip-3009
4. M. De Rossi, D. Crapis, J. Ellis, and E. Reppel, *ERC-8004: Trustless Agents*, Ethereum Improvement Proposals, 2025. https://eips.ethereum.org/EIPS/eip-8004
5. Shopify & Google, *Universal Commerce Protocol (UCP) & Shop MCP Documentation*, 2026. https://shopify.dev/
6. Anthropic / Agentic AI Foundation, *Model Context Protocol (MCP) Specification*, 2024–2025. https://modelcontextprotocol.io/
7. Monad Labs, *Monad Architecture & Testnet Documentation (Chain ID 10143: Parallel Execution, MonadBFT, MonadDB)*, 2025–2026. https://docs.monad.xyz/
8. N. Mahana, *midnightx402: Human-First Commerce Agent (Baseline Architecture)*, GitHub, 2026. https://github.com/nikhilmahana/midnightx402
