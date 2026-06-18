# SuiTrustPay Protocol Architecture

SuiTrustPay separates protocol truth from product convenience.

## On-Chain Responsibilities

The Move package in `packages/protocol` owns the trusted commerce state:

- `Order`: merchant, buyer, USDC amount, metadata hash, external ID, protection deadline, status.
- `Escrow<T>`: USDC amount, buyer, merchant, release time, lock/release/refund state.
- `Blacklist`: shared address list, admin-guarded, all merchants share the same blocklist.
- `Dispute`: refund proposal state, jury, refund votes, merchant votes.
- `Evidence`: Walrus blob ID, content hash, submitter, storage cost, accepted flag.
- `MerchantProfile`, `BuyerProfile`, `JurorProfile`: reputation surfaces.

The Move module uses generic coin custody. After the swap, the PTB passes the exact settlement coin into `trust_protocol::lock_escrow<T>`, which stores the coin as `Balance<T>` inside `Escrow<T>`.

```txt
Input Token
  -> Aftermath Router
  -> USDC
  -> trust_protocol::lock_escrow<Coin<USDC>>
  -> Escrow<USDC> custody object
```

Release/refund functions consume `Escrow<T>` and return `Coin<T>`, so the PTB executor decides whether to transfer the returned coin to the merchant or buyer.

### External ID

Every `Order` carries an `external_id: vector<u8>` supplied by the off-chain API. This field is emitted in every protocol event (`OrderCreated`, `EscrowLocked`, `EscrowReleased`) so off-chain consumers can match chain events to API-created orders without maintaining a join table. The `external_id` is a simple deterministic bridge between the off-chain and on-chain namespaces.

### Events

The protocol emits the following events for off-chain consumers:

| Event | Emitted By | Key Fields |
|---|---|---|
| `OrderCreated` | `create_order` | `order_id`, `external_id`, `merchant`, `amount_usdc`, `protection_deadline` |
| `EscrowLocked` | `lock_escrow` | `order_id`, `escrow_id`, `external_id`, `buyer`, `merchant`, `amount_usdc` |
| `EscrowReleased` | `release_to_merchant` | `order_id`, `escrow_id`, `external_id`, `merchant`, `amount_usdc` |
| `DisputeOpened` | `open_dispute` | `dispute_id`, `order_id`, `escrow_id`, `buyer` |
| `EvidenceSubmitted` | `submit_evidence` | `evidence_id`, `dispute_id`, `submitter`, `storage_cost` |
| `VotingStarted` | `start_voting` | `dispute_id`, `order_id` |
| `VoteCast` | `vote` | `dispute_id`, `juror`, `vote` |
| `DisputeResolved` | `resolve_dispute` | `dispute_id`, `order_id`, `refund_wins` |

### Blacklist

The `Blacklist` shared object stores a `vector<address>` guarded by the `AdminCap`. It is created once in the module initializer and shared across all merchants. `lock_escrow<T>` asserts the buyer is not blacklisted before locking funds. Admin operations include `add_to_blacklist` and `remove_from_blacklist`. The address `@0x0` is never considered blacklisted.

`packages/chain` now builds a real Sui `Transaction` object for the checkout path. The MVP serializes the transaction JSON into the payment intent so the API/UI can inspect the Move calls before sponsor/user signing. Production execution should switch this serialization to BCS transaction bytes after object references, gas owner, gas payment, and sponsor budget are fully resolved.

## Off-Chain Responsibilities

The service layer exists only to make the protocol usable:

- Hosted Checkout
- Merchant Dashboard
- SDK/API
- Webhook delivery
- **Event-driven projection** — cursor-based poller reads Sui events directly via `queryEvents`
- Notifications
- Walrus upload helper

The API no longer maintains a separate state store for on-chain data. Instead, an `EventPoller` (in `apps/api/src/event-poller.ts`) subscribes to protocol events using cursor-driven polling via `SuiClient.queryEvents()`. Each event's `external_id` field maps directly to an API-created order ID, so the poller updates the local projection deterministically without indexer infrastructure. This replaces the previous in-memory/SQLite state map.

## Dispute Flow

```txt
escrowed order
  -> buyer opens refund proposal within protection window
  -> evidence phase records Walrus blob IDs and hashes
  -> voting phase accepts juror votes
  -> resolution releases escrow to buyer or merchant
```

The jury model follows the PRD target of 5 buyer-side jurors, 5 merchant-side jurors, and 1 neutral juror. The MVP API seeds this deterministically; the Move module accepts the selected jury vector so a future random selection module can be plugged in.

## Walrus Evidence Contract

Evidence payloads should not be stored directly on-chain.

Store on Walrus:

- file bytes
- content metadata
- optional encrypted bundle

Store on-chain:

- `walrus_blob_id`
- `content_hash`
- `storage_cost`
- `submitter`
- `accepted`

Fee rule:

```txt
submitter pays first
losing party reimburses accepted evidence cost after judgment
```

The Move module includes `storage_cost` and `accepted` fields so the reimbursement executor can be added without changing evidence identity.

## Current Verification

- TypeScript service/apps: `bun run typecheck`
- Production frontend/API build: `bun run build`
- Chain PTB builder tests: `bun run test:chain`
- Move protocol: `sui move build` from `packages/protocol`
- Move protocol tests: `sui move test` from `packages/protocol`
