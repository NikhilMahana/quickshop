# Demo UI Specification

## Experience Goal

The judge should experience one transaction progressing through eight stages, not navigate between disconnected dashboards.

```text
Agent → Intent → Offers → Guardrails → Authorization → Rain → Payout → Reputation
```

Use a persistent transaction workspace:

- Top bar: product name, sandbox status, agent identity, connected wallet.
- Progress rail: eight stages with `waiting`, `active`, `complete`, and `failed` states.
- Main stage: the current decision or operation.
- Evidence drawer: identifiers, hashes, timestamps, and raw status fields on demand.
- Persistent summary: budget, selected offer, Net Human Cost, capacity, and outcome.

The primary demo should advance with one clear action per stage. Completed stages remain inspectable without losing transaction state.

## Shared Display Rules

- All money values derive from integer cents and display as USD.
- Show `Net Human Cost = price - confirmed user return` beside every eligible offer.
- A pending Base payout must not reduce realized Net Human Cost.
- Distinguish `estimated`, `guaranteed`, and `confirmed` user return.
- Never display PAN or CVC. Show card ID, last four, policy, and status only.
- Show chain names beside every payment reference.
- Use status text with icons; do not rely on color alone.
- Keep technical identifiers collapsed by default but accessible for judges.

## Stage 1: Agent

### Purpose

Establish who is acting and why it currently has `$1,500` of capacity.

### Required data

- ERC-8004 agent ID
- Agent wallet
- Monad network
- Capabilities
- Settled transaction count
- Settled volume
- Policy violations
- Current capacity and expiry

### Primary action

`Create purchase intent`

### Acceptance criteria

- Capacity is presented as derived authority, not a wallet balance.
- A `View reputation evidence` control opens the evidence drawer.
- The demo agent displays 12 prior settlements and `$1,500` capacity.

## Stage 2: Intent

### Purpose

Capture the human's goal and hard constraints.

### Required controls

- Natural-language request
- Maximum budget
- Category
- Required quality tier
- Expiration
- Allowed merchant categories

### Primary action

`Find qualifying offers`

### Demo values

```text
Request: Find me a laptop for graduate school
Budget: $1,500
Category: Electronics
Quality: Medium or better
MCC: 5732
```

### Acceptance criteria

- Hard constraints are visibly labeled.
- The user confirms constraints before discovery begins.
- The structured intent is available in the evidence drawer.

## Stage 3: Offers

### Purpose

Make the human-first decision legible.

### Required columns

- Merchant
- Quality
- Price
- Merchant reward
- User return
- Net Human Cost
- Eligibility

### Ranking behavior

1. Remove offers that fail hard constraints.
2. Sort by lowest Net Human Cost.
3. Break exact cost ties with quality.
4. Use agent economic upside only after human outcomes tie.

### Primary action

`Evaluate selected offer`

### Acceptance criteria

- Scholar Systems is selected in `laptop-shared-value` at `$1,330` Net Human Cost.
- Degree Devices is selected in `laptop-human-first` despite paying no reward.
- The UI states the deciding comparison, not a vague AI explanation.
- Agent earnings and user return are visually distinct.

## Stage 4: Guardrails

### Purpose

Show independent checks becoming one deterministic policy.

### Required rows

- Budget Agent
- Merchant Risk Agent
- Domain Policy Agent
- Agent Capacity

Each row shows status, constraints, reason codes, signature state, and latency.

### Compiled policy

```text
Maximum: $1,450
Allowed MCCs: 5732
Expiry: 30 minutes
Decision: ALLOW
```

### Primary action

`Create scoped Rain card`

### Acceptance criteria

- Any missing mandatory result visibly fails closed.
- The strictest amount and earliest expiry are identified.
- Advisory checks cannot loosen the compiled policy.

## Stage 5: Authorization

### Purpose

Explain capacity and Rain's actual network envelope before card creation.

### Required calculation

```text
User maximum:                   $1,500.00
Guardrail maximum:              $1,450.00
Agent capacity:                 $1,500.00
Effective hard ceiling:         $1,450.00
Rain amountInUSDCents:           120,833
Rain 1.2x authorization limit:  $1,449.99
Purchase quote:                 $1,420.00
```

### Primary action

`Authorize delegated purchase`

### Acceptance criteria

- The `1.2x` behavior is visible before submission.
- The UI distinguishes agent capacity from the effective transaction ceiling.
- No card request is possible if the quote exceeds the computed Rain ceiling.

## Stage 6: Rain

### Purpose

Show real sandbox execution rather than an animation standing in for execution.

### Lifecycle

```text
Collateral funded → Card issued → Authorized → Settled → Transaction read back
```

### Required data

- Rain card ID and last four
- Amount and MCC restrictions
- Expiration
- Rain transaction ID
- Authorization status
- Settlement status and completion reason
- Idempotency status

### Primary action

`Claim merchant reward`

### Acceptance criteria

- Reward action remains disabled until settlement is confirmed.
- Decline and API failure states stop progression.
- Refund and reversal outcomes remain representable after settlement.

## Stage 7: Payout

### Purpose

Show that merchant compensation becomes human value only after delivery.

### Timeline

```text
Merchant reward:  $150 USDC on Monad       Confirmed
Agent allocation: $60 USDC on Monad        Retained
Bridge / relayer: $90 USDC Monad → Base    Confirmed
User payout:      $90 USDC on Base         Confirmed
```

### Required references

- Monad merchant-payment transaction hash
- Bridge or relayer reference
- Base user-payout transaction hash
- Reward claim ID
- Revenue split version

### Primary action

`Record commerce reputation`

### Acceptance criteria

- Net Human Cost remains `$1,420` while payout is pending.
- It updates to `$1,330` only after Base payout confirmation.
- A failed bridge or payout shows `$0` confirmed user return.
- The UI does not imply that Rain performs the cross-chain bridge.

## Stage 8: Reputation

### Purpose

Join execution and payment evidence into the agent's Monad reputation.

### Required evidence

- Agent ID
- Intent hash
- Offer hash
- Policy bundle hash
- Rain transaction reference hash
- Monad merchant-payment hash
- Bridge reference hash
- Base user-payout hash
- Realized Net Human Cost
- Agent earnings and user return
- Outcome and timestamp

### Before and after

```text
Settlements: 12 → 13
Volume: $8,420 → $9,840
Verified user return: $0 → $90
Policy violations: 0
Capacity: $1,500 → $2,000
```

### Primary action

`Run failure scenario`

### Acceptance criteria

- Capacity change shows the exact deterministic rule and evidence.
- Monad transaction status is visible.
- No private card or user data appears in onchain evidence.

## Failure State

Use `laptop-hard-budget-denial` without leaving the transaction workspace.

The Offers stage should show all three offers as ineligible and stop progression:

```text
Decision: DENY
Reason: NO_OFFER_WITHIN_HARD_BUDGET
Rain card: Not created
Merchant reward: Not claimable
```

The progress rail marks subsequent stages as `blocked`, not `failed`, because prohibited work was never attempted.

## Responsive Behavior

### Desktop

- Progress rail remains visible beside the current stage.
- Offer comparison uses a table.
- Evidence opens in a right-side drawer.

### Mobile

- Progress rail becomes a compact stage header.
- Offers become vertically stacked comparison rows, preserving Net Human Cost prominence.
- Evidence opens as a full-height sheet.
- Primary action remains reachable without covering transaction details.

## Demo Readiness Checklist

- Primary scenario loads from `data/demo-catalog.json`.
- Every stage has deterministic fixture data for offline fallback.
- Live Rain and chain statuses are visually distinguishable from fixture data.
- Refresh restores the active transaction by ID.
- Repeated clicks cannot duplicate card creation, reward claims, receipts, or payouts.
- The complete success path fits within three minutes.