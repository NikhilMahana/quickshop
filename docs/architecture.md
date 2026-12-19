# QuickShop Architecture — Migration from Virtual Cards to Pure x402 v2

QuickShop evolved from [`midnightx402`](https://github.com/nikhilmahana/midnightx402) by **removing the Rain virtual card layer completely** and unifying checkout, guardrails, merchant incentives, and user cashback onto **HTTP 402 / x402 v2 (EIP-3009 USDC)** on **Monad Testnet (`eip155:10143`)** with **Shopify UCP** discovery and **ERC-8004** on-chain agent identity and reputation.

## What Was Removed (Rain Virtual Cards)

- `src/rain/` client, collateral funding, session RSA/AES decryption, virtual card issuance, and 1.2× ceiling math (`submitAmount = floor(H / 1.2)`).
- `RAIN_API_KEY`, `RAIN_TEAM_ID`, `RAIN_USER_ID`, `RAIN_CONTRACT_ID` environment variables.
- Custodial `consumeForRain` pathway and `consumedRainIntents` state in `CashbackCreditVault.sol`.
- Rain card tab, pink card mock UI, and `rain-logo.png` asset in `ui-demo/`.
- Legacy card-settlement references across receipts, reputation indexer, orchestrator, economics pipeline, and ERC-8004 agent capabilities.

## What Replaced It (Direct x402 v2 + Deterministic Guardrails)

| Dimension | Legacy (`midnightx402` + Rain) | QuickShop (Pure `x402 v2`) |
|---|---|---|
| Payment handshake | Card API collateral + virtual card PAN | Real **HTTP `402 Payment Required`** (`PAYMENT-REQUIRED` header) |
| Settlement primitive | Custodial card authorization & clearing | **EIP-3009 `TransferWithAuthorization`** in USDC |
| Budget enforcement | Requires `floor(H / 1.2)` buffer for 1.2× card ceiling | **Exact micro-USDC ceiling** (`amountCents <= maxAmountCents`, 0% padding) |
| Replay protection | Idempotency keys on centralized REST API | Cryptographic **single-use 32-byte nonce** + time window |
| Cashback payout | Cross-chain bridge / Rain collateral top-up | **Non-custodial `claimCashback()`** in USDC on Monad or `applyCreditToX402()` |
| Agent identity & trust | ERC-8004 `#1810` (capability: `rain-scoped-cards`) | ERC-8004 `#1810` (capabilities: `x402-checkout`, `cashback-vault`) |
| Receipt schema | `receipt.rain.*` | `receipt.settlement.{ rail: "x402", x402Version: 2, network, paymentRefHash, authorizationNonce }` |

## Eight-Stage Fail-Closed Pipeline

```text
1. identity       → ERC-8004 NFT #1810 verified on Monad Testnet
2. intent         → Natural-language prompt parsed to query, shipping, hard budget
3. offers         → Shopify UCP MCP search + merchant attention auction (≤3% bid, 60/40 split)
4. guardrails     → Signed budget, merchant-risk (MCC), and domain-policy compiler (exact ceiling)
5. authorization  → Reputation-gated delegated capacity tier ($100 / $250 / $500)
6. x402           → HTTP 402 challenge → exact EIP-3009 USDC authorization → verify & settle
7. payout         → CashbackCreditVault deposits bid: 60% user cashback, 40% agent reward
8. reputation     → Privacy-safe receipt hash + ERC-8004 feedback updates future capacity
```

Any denial or failure at stage `k` immediately marks stages `k+1 ... 8` as `blocked` and prevents side effects.

## Deployed Baseline vs. Refactored Contracts

- **Inherited Monad Testnet Baseline** (from `midnightx402`):
  - ERC-8004 Identity Registry: `0x8004A818BFB912233c491871b3d84c89A494BD9e`
  - ERC-8004 Reputation Registry: `0x8004B663056A597Dffe9eCcC1965A193B7388713`
  - `CommerceReceiptRegistry`: `0x16710d3fc7b8ae28427b76a476641ff367283b19`
  - `AgentCapacityRegistry`: `0xf9a01c8d1943f4f27307525901332f960477e8cd`
- **Refactored in QuickShop (compiled locally with `solc 0.8.30`)**:
  - `CashbackCreditVault.sol` v2 — adds non-custodial `claimCashback()` and `applyCreditToX402()`, removing all Rain state and events.
