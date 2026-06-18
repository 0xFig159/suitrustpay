# SuiTrustPay

## One-Liner

SuiTrustPay is a multi-asset Sui commerce platform that combines DEX-routed checkout, USDC settlement, on-chain escrow, DAO-style dispute resolution, Walrus evidence records, and merchant operations tooling.

## Short Description

SuiTrustPay upgrades crypto checkout from a simple transfer button into trusted commerce infrastructure. Buyers can pay with supported Sui ecosystem assets, the checkout routes payment value toward USDC settlement, funds are locked in an on-chain escrow object, and each order has a protection window before merchant release. If something goes wrong, the buyer can open a refund proposal, attach Walrus evidence references, and route the dispute through a transparent jury workflow.

Merchants still get a Stripe-like developer experience: create an order through an SDK or API, send the buyer to hosted checkout, track orders in a dashboard, and receive webhooks. Under the hood, Sui object ownership and Move state transitions make the payment, escrow, dispute, evidence, and reputation surfaces auditable.

## Track Fit

Primary track: **Payments & Wallets**

SuiTrustPay builds real payment rails for Sui commerce:

- hosted checkout
- wallet execution on Sui testnet
- on-chain escrow custody
- DEX-routed settlement abstractions
- merchant SDK/API
- dashboard and webhook projection

Secondary fit: **Walrus**

The dispute system is designed around evidence files stored off-chain with verifiable references:

- evidence file goes to Walrus
- blob ID is recorded in the dispute object
- content hash is recorded on-chain
- accepted evidence cost can be reimbursed during judgment

## Problem

Crypto payments are easy to send but hard to trust.

For buyers, paying a merchant on-chain usually means immediate finality with limited recourse. For merchants, accepting crypto creates operational complexity around wallets, chain state, token conversion, disputes, refunds, and customer support. Existing checkout products focus on receiving funds, but commerce often needs more than payment: it needs protection, evidence, settlement, and reputation.

## Solution

SuiTrustPay provides a commerce protocol with four layers:

1. **Multi-Asset Checkout**: merchants create orders through API/SDK and buyers pay through a hosted checkout with Sui assets such as SUI, USDC, WAL, CETUS, DEEP, and NS.
2. **DEX Settlement Layer**: quotes and execution plans route non-USDC input assets toward merchant-denominated USDC settlement.
3. **On-Chain Escrow**: settlement is locked in a Move `Escrow<T>` object instead of going directly to the merchant.
4. **Dispute Court**: buyers can open refund proposals, submit Walrus evidence references, and enter a jury voting workflow.
5. **Reputation Layer**: merchant, buyer, and juror profiles expose public commerce reputation.

## What Is Built

### Move Protocol

Located in `packages/protocol`.

Implemented objects:

- `Order`
- `Escrow<T>`
- `Blacklist`
- `Dispute`
- `Evidence`
- `MerchantProfile`
- `BuyerProfile`
- `JurorProfile`

Implemented protocol transitions:

- create order with external ID bridging
- lock escrow with blacklist guard and Coin<T> custody
- release escrow after protection window
- admin add/remove blacklist
- open dispute
- submit evidence metadata
- start voting
- cast votes
- resolve dispute and return settlement coin to buyer or merchant path

Protocol emits eight structured events (`OrderCreated`, `EscrowLocked`, `EscrowReleased`, `DisputeOpened`, `EvidenceSubmitted`, `VotingStarted`, `VoteCast`, `DisputeResolved`) with `external_id` fields. Off-chain consumers match events to API-created orders by `external_id` without maintaining a join table.

### Chain Builder

Located in `packages/chain`.

Builds a real Sui `Transaction` JSON containing:

- DEX-routed quote and execution-plan metadata for token-to-USDC settlement
- `trust_protocol::create_order`
- `SplitCoins`
- `trust_protocol::lock_escrow<0x2::sui::SUI>`
- transfer of created order and escrow objects to payer

The current testnet mode uses SUI as the settlement coin and splits from the connected wallet gas coin so judges can run the flow immediately on testnet.

### API

Located in `apps/api`.

Implemented endpoints:

- `POST /v1/orders`
- `GET /v1/orders`
- `GET /v1/orders/:id`
- `POST /v1/quotes`
- `POST /v1/payments/intent`
- `POST /v1/payments/confirm`
- `GET /v1/payments`
- `GET /v1/escrows`
- `POST /v1/disputes`
- `GET /v1/disputes`
- `POST /v1/walrus/upload`
- `POST /v1/evidence`
- `POST /v1/disputes/start-voting`
- `POST /v1/disputes/vote`
- `POST /v1/disputes/resolve`
- `POST /v1/blacklist`
- `DELETE /v1/blacklist`
- `GET /v1/blacklist`
- `GET /v1/webhooks/events`
- `GET /v1/checkout/config`
- `GET /v1/dashboard/summary`

### Frontend

Located in:

- `apps/checkout`
- `apps/dashboard`

Checkout supports:

- Sui wallet connect
- multi-asset token selection
- DEX route quote preview
- slippage, minimum output, and settlement preview
- PTB preview
- real testnet wallet signing/execution through dapp-kit
- escrow confirmation with digest

Dashboard supports:

- multi-asset payment routing ledger
- escrow operations and TVL projection
- dispute/refund operations
- reputation panel
- webhook event projection
- API key and settlement wallet panels

### SDK

Located in `packages/sdk`.

Merchant-facing API:

```ts
import { SuiTrustPay } from "@suitrustpay/sdk";

const trustpay = new SuiTrustPay({
  apiKey: "sk_test_xxx",
  environment: "testnet",
});

const session = await trustpay.checkout.createSession({
  amount: 49,
  currency: "USDC",
  protectionWindow: "24h",
});

const quote = await trustpay.quotes.create({
  orderId: session.order.id,
  inputToken: "WAL",
  slippageBps: 50,
});

const intent = await trustpay.payments.createIntent({
  orderId: session.order.id,
  inputToken: quote.inputToken,
  slippageBps: quote.slippageBps,
});
```

## Testnet Deployment

- Network: Sui testnet
- Package: `0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547`
- Shared `ProtocolConfig`: `0xc157aa52e56e8cb4c6bf685d0efe20266f3a1c424d241cbb5961d504540cfb9a`
- Publish digest: `75mqZBodZBEzZ4p29M6u8t4ufjm26m3os2e9GjgTnN8d`
- Deployment metadata: `deployments/testnet.json`

## Technical Architecture

```txt
Merchant Site
  -> SDK/API
  -> Hosted Checkout
  -> Sui Wallet
  -> DEX Route / USDC Settlement Plan
  -> Sui Move Protocol
      -> Order Registry
      -> Escrow Vault
      -> Blacklist (shared)
      -> Dispute Court
      -> Evidence Registry
      -> Reputation Profiles
  -> Event Poller (cursor-driven, queryEvents)
  -> API Projection / Dashboard / Webhooks
```

## Why Sui

Sui is a strong fit because Sui objects map naturally to commerce state:

- orders are objects
- escrows are custody objects
- disputes are stateful objects
- evidence records are auditable objects
- reputation profiles are composable public objects

Move's resource semantics help prevent accidental duplication or double-spend style mistakes in escrow handling.

## Why Walrus

Dispute evidence should not live directly on-chain. SuiTrustPay stores evidence file references as:

- Walrus blob ID
- content hash
- submitter
- storage cost
- accepted flag

This keeps the chain state compact while preserving verifiability.

## Demo Flow

1. Start API, checkout, and dashboard.
2. Create a protected order from the dashboard or API.
3. Open hosted checkout.
4. Connect Sui testnet wallet.
5. Select a non-USDC input asset such as `WAL` or `SUI`.
6. Show DEX route, minimum USDC output, slippage, price impact, and escrow protection window.
7. Generate the payment intent and PTB preview.
8. Sign and execute transaction.
9. Show order moved into escrow.
10. Open dashboard and show payment routing, escrow TVL, dispute queue, webhook, and reconciliation projection.
11. Show Move package and testnet deployment metadata.

## What Makes It Different

Most crypto checkout products optimize for payment acceptance. SuiTrustPay optimizes for trusted commerce:

- buyer protection
- merchant protection
- on-chain escrow
- on-chain blacklist (shared across all merchants)
- event-driven status projection (no indexer required)
- dispute evidence
- jury resolution
- public reputation
- DEX-routed multi-asset settlement
- developer-friendly checkout, dashboard, webhooks, and SDK

## Current Limitations

- Testnet execution can use SUI as a stand-in settlement coin for immediate judge execution.
- Production USDC settlement requires configuring a USDC coin type/object and connecting the live DEX swap leg.
- DEX quotes are structured behind a provider abstraction. The hackathon default uses a deterministic mock provider; an optional Aftermath adapter can be enabled with `DEX_PROVIDER=aftermath` after installing the SDK and configuring supported testnet coin types.
- API projection is persisted in SQLite at `.suitrustpay/testnet.sqlite` by default for local judging.
- Evidence content can be uploaded to the public Walrus testnet publisher through `POST /v1/walrus/upload`, then attached to disputes through `POST /v1/evidence`.
- Event poller uses cursor-driven polling (`queryEvents`) instead of streaming; Sui `subscribeEvent` is deprecated. GraphQL subscriptions are planned for a future release.

## Roadmap

### Next 2 Weeks

- Add hosted deployment for API and frontends.
- Add real Walrus upload helper.
- Add indexer for Move events.
- Add live DEX quote provider and USDC settlement coin configuration.

### Next 1-2 Months

- Add swap execution provider integrations.
- Add sponsor transaction service where appropriate for merchant-paid execution.
- Add dispute jury randomization.
- Add merchant onboarding and API key management.

### Longer Term

- Reputation-weighted jury selection.
- Evidence fee reimbursement executor.
- Subscription and usage-metered billing.
- Multi-chain merchant abstraction while keeping Sui as the trust protocol layer.

## Verification

Commands run:

```bash
bun run typecheck
bun run test:chain
bun run test:protocol
bun run build
```

Testnet dry-run succeeded for the checkout PTB and created two objects.

## Team Notes

This repository is structured as a Bun monorepo with Vite React apps and a Sui Move protocol package.

The project is ready for a hackathon demo, technical review, and follow-up deployment.
