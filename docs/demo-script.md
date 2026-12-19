# QuickShop — 3-Minute YouTube / Class Demo Script

**Format:** Screen recording of `http://localhost:5176` (with browser DevTools Network tab optional to highlight the real HTTP `402` status code).

---

### 0:00 – 0:25 | Intro & Problem Statement
- Show the QuickShop split-screen interface.
- **Say:** *"Hi, I'm Nikhil Mahana. For my NYU final project, I built **QuickShop** — a human-first autonomous commerce agent that removes legacy virtual credit cards like Rain and replaces them with direct **HTTP 402 / x402 v2** stablecoin settlement, deterministic guardrails, **Shopify UCP** discovery, and **ERC-8004** on-chain reputation on Monad."*
- *"Traditional virtual cards force workarounds like a 1.2× authorization ceiling buffer and custodial collateral pools. With x402 and EIP-3009 USDC, the agent signs the exact micro-USDC amount—zero padding, zero card rails."*

### 0:25 – 0:55 | Discovery & Human-First Auction (Stages 1–3)
- Click the prompt chip **`Buy running shoes under $50`** (or type a custom query).
- Point out the top phase bar lighting up: `identity → intent → offers`.
- **Say:** *"First, the agent verifies its ERC-8004 identity `#1810` on Monad. Then it parses the user's hard budget of `$50` and queries **Shopify's Universal Commerce Protocol (UCP)** catalog. Merchants bid up to 3% for attention, split strictly 60% cashback to the human and 40% to the agent. Crucially, ranking minimizes **Net Human Cost**—price minus cashback—so a high bid can never override a cheaper option."*

### 0:55 – 1:30 | Guardrails & Human Approval (Stages 4–5)
- Show the `guardrails` message bubble: `exact ≤ $50.00`, `MCC allowlist: pass`, `x402 padding: 0%`.
- Open the **`$`** wallet popover → click **`402 Guardrail`** tab to show the emerald `HTTP 402 · v2` vault card (`EIP-3009 EXACT CEILING`, `NON-CUSTODIAL`).
- **Say:** *"Before any payment is signed, our deterministic policy compiler checks budget, MCC allowlist, expiration, and ERC-8004 reputation-gated capacity. The user gets a final approve/reject gate and can even click another offer to override."*

### 1:30 – 2:15 | Live HTTP 402 Handshake & Cashback Vault (Stages 6–7)
- Click **`Approve & Pay (x402)`**.
- *(Tip: If Network tab is open, point at `POST /api/x402/challenge` returning **HTTP `402 Payment Required`** with the base64 `PAYMENT-REQUIRED` header!)*
- Show `POST /api/x402/settle` returning the EIP-3009 nonce and settlement hash, then the **60/40 CashbackCreditVault** payout and privacy-safe receipt.
- **Say:** *"On approval, the merchant returns a real **HTTP 402 Payment Required** challenge. QuickShop verifies the guardrails, signs an exact-amount EIP-3009 `TransferWithAuthorization` payload, and settles in USDC. Then `CashbackCreditVault` splits the merchant incentive 60% directly back to the buyer as claimable USDC and 40% to the agent—no cross-chain bridge or card top-up needed."*

### 2:15 – 2:45 | ERC-8004 Reputation & Fail-Closed Guarantee (Stage 8)
- Click a star rating (e.g., 5 stars = `100 / 100`). Show the rank score updating in the **`A`** profile popover.
- *(Optional quick clip)* Run `npm test` or show `http://localhost:5175` **Hard denial** scenario where an over-budget `$120` offer with a huge `$5` incentive is **DENIED** at `guardrails` and `x402`, `payout`, `reputation` are all `blocked`.

### 2:45 – 3:00 | Wrap-Up
- **Say:** *"All code, refactored Solidity contracts, automated tests, and the 2-page technical paper are included in the submission folder. Thanks for watching!"*
