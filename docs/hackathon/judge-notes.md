# Judge Notes

## What To Look At First

1. Move protocol: `packages/protocol/sources/trust_protocol.move`
2. Testnet deployment: `deployments/testnet.json`
3. Chain PTB builder: `packages/chain/src/index.ts`
4. Event poller: `apps/api/src/event-poller.ts`
5. Checkout wallet execution: `apps/checkout/src/App.tsx`
6. Dashboard projection: `apps/dashboard/src/App.tsx`

## Commands

```bash
bun install
bun run typecheck
bun run test:chain
bun run test:protocol
bun run build
```

## Testnet Package

```txt
0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547
```

## Why This Is More Than A Payment Gateway

A normal payment gateway has a narrow state machine:

```txt
created -> paid -> settled
```

SuiTrustPay models commerce:

```txt
created -> escrowed -> released
                  |
                  -> disputed -> evidence -> voting -> refunded/released
```

That state lives in Move objects, not just in a private database.

## Sui-Specific Technical Points

- `Escrow<T>` stores `Balance<T>`, so custody is controlled by the protocol object.
- Settlement is generic over coin type.
- `Blacklist` is a shared object across all merchants, guarded by `AdminCap`.
- `Order` carries an `external_id` field that bridges the off-chain API namespace to on-chain events.
- Eight structured events (`OrderCreated`, `EscrowLocked`, `EscrowReleased`, `DisputeOpened`, `EvidenceSubmitted`, `VotingStarted`, `VoteCast`, `DisputeResolved`) with `external_id` fields for off-chain matching.
- The `EventPoller` (`apps/api/src/event-poller.ts`) uses cursor-driven polling via `SuiClient.queryEvents()` instead of an indexer.
- Dispute evidence records Walrus blob IDs and hashes rather than raw files.
- Move tests cover release, refund, and blacklist paths.
- The checkout PTB builds real Sui transaction JSON and executes through dapp-kit.

## Known MVP Tradeoffs

- SUI is used as the testnet settlement coin for easy judging.
- USDC settlement and Aftermath swap are next integration steps.
- Sponsored gas is designed but not shipped with a production sponsor signer.
- The event poller uses polling instead of streaming (Sui `subscribeEvent` has been deprecated).
- GraphQL subscriptions are planned but not yet available; cursor polling is the recommended alternative.

## Suggested Evaluation Framing

Score this project on:

- usefulness for real-world Sui commerce
- quality of Move object modeling
- completeness of merchant-facing UX
- evidence/dispute architecture
- event-driven projection without indexer dependency
- on-chain blacklist shared across merchants
- path from hackathon prototype to production
