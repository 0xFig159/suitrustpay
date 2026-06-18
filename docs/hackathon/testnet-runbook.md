# SuiTrustPay Testnet Runbook

This runbook is scoped to the hackathon testnet build. It prioritizes an end-to-end runnable flow over mainnet production infrastructure.

## What runs end-to-end on testnet

- Hosted checkout with Sui wallet connection.
- Multi-asset quote preview for `SUI`, `USDC`, `WAL`, `CETUS`, `DEEP`, and `NS`.
- Mock Sui DEX router metadata for deterministic judging, with an optional `DEX_PROVIDER=aftermath` live-router adapter for environments where the Aftermath SDK and testnet coin types are configured.
- Walrus testnet publisher upload for evidence blobs through `POST /v1/walrus/upload`.
- SQLite-backed API projection so local testnet orders, quotes, payments, escrows, disputes, evidence, and webhooks survive API restarts.
- Testnet PTB construction for `trust_protocol::create_order` and `trust_protocol::lock_escrow<T>`.
- Dashboard projection for payment routing, escrow operations, disputes, webhooks, and reconciliation.
- Merchant SDK calls for checkout sessions, orders, quotes, payment intents, payment confirmation, disputes, evidence, votes, resolution, dashboard summary, and testnet DAO case creation.

## Testnet constraints

- The default settlement coin is `0x2::sui::SUI` with `SUI_SETTLEMENT_COIN_OBJECT_ID=gas` so judges can execute the wallet flow immediately.
- Real USDC settlement can be tested by setting `SUI_SETTLEMENT_COIN_TYPE` and `SUI_SETTLEMENT_COIN_OBJECT_ID` to a testnet USDC coin owned by the payer/sponsor flow.
- DEX routing is modeled behind the provider interface. The default mock provider is deterministic; the optional Aftermath adapter requires installing the Aftermath SDK and setting `DEX_PROVIDER=aftermath` plus coin type environment variables.
- API state is persisted to `.suitrustpay/testnet.sqlite` by default. Set `SUITRUSTPAY_PERSISTENCE=memory` for disposable demo state.

## Setup

```bash
bun install
cp .env.testnet.example .env
bun run typecheck
bun run test:chain
bun run build
```

## Run locally

Use three terminals:

```bash
bun run dev:api
bun run dev:checkout
bun run dev:dashboard
```

Default URLs:

- API: `http://localhost:8787`
- Checkout: `http://localhost:5173`
- Dashboard: `http://localhost:5174`

## Demo flow

1. Open the checkout app and create a demo checkout.
2. Connect a Sui testnet wallet.
3. Select an input asset such as `WAL` or `SUI`.
4. Review DEX route, price impact, slippage guard, minimum USDC output, and PTB execution plan.
5. Sign the transaction and confirm escrow.
6. Open dashboard and review multi-asset payment routing, escrow TVL, dispute operations, and webhook projection.
7. Open a refund proposal, submit evidence metadata, start voting, cast votes, and resolve the dispute.

## Walrus evidence upload

The API can upload evidence content to the public Walrus testnet publisher:

```bash
curl -X POST http://localhost:8787/v1/walrus/upload \
  -H "content-type: application/json" \
  -d '{
    "submitter": "0xbuyer_testnet",
    "fileName": "refund-evidence.json",
    "contentType": "application/json",
    "content": "{\"reason\":\"Item was not delivered\",\"orderId\":\"ord_demo\"}",
    "epochs": 2
  }'
```

The response includes `blobId`, `contentHash`, and a Walrus aggregator `readUrl`. Use those fields with `POST /v1/evidence`.

## Optional live DEX quote mode

Default judging mode uses the mock DEX provider because it is deterministic and does not depend on third-party router availability. To test a live Aftermath quote provider:

1. Install the Aftermath TypeScript SDK in the workspace used by the API runtime.
2. Set `DEX_PROVIDER=aftermath`.
3. Set `SUI_COIN_TYPE_<TOKEN>` values for non-SUI testnet assets that the router supports.
4. Restart `bun run dev:api`.

The code follows Aftermath's router model: `getCompleteTradeRouteGivenAmountOut` for quotes and a provider execution plan compatible with `addTransactionForCompleteTradeRoute` for future swap-leg PTB insertion.

## SDK smoke test

```ts
import { SuiTrustPay } from "@suitrustpay/sdk";

const client = new SuiTrustPay({
  apiKey: "sk_test_hackathon",
  environment: "testnet",
});

const session = await client.checkout.createSession({
  amount: 49,
  currency: "USDC",
  protectionWindow: "24h",
  metadata: { source: "hackathon-runbook" },
});

const quote = await client.quotes.create({
  orderId: session.order.id,
  inputToken: "WAL",
  slippageBps: 50,
});

const intent = await client.payments.createIntent({
  orderId: session.order.id,
  inputToken: quote.inputToken,
  slippageBps: quote.slippageBps,
});
```
