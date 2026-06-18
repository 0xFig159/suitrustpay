# SuiTrustPay

Multi-asset trusted commerce infrastructure for Sui.

SuiTrustPay is a Stripe-like checkout and operations layer for Sui merchants. It combines DEX-routed payment acceptance, USDC settlement, on-chain escrow, dispute workflows, Walrus evidence records, and merchant-facing APIs:

- Buyers can pay with supported Sui ecosystem assets.
- DEX routing quotes the payment into merchant-denominated USDC settlement.
- The protocol locks the settlement coin in on-chain escrow instead of releasing funds immediately.
- Orders have a protection window before merchant release.
- Refund proposals can attach Walrus evidence references.
- DAO jurors resolve disputes and reputation updates are protocol-visible.
- Merchants get SDK/API order creation, hosted checkout, payment/escrow operations dashboards, and lifecycle webhooks.

## Structure

```txt
apps/
  api/        Hono API for orders, quotes, escrow, disputes, evidence, dashboard data
  checkout/   Hosted checkout Vite React app
  dashboard/  Merchant protocol console
packages/
  sdk/        Merchant TypeScript SDK
  chain/      DEX quote, PTB, escrow, settlement boundaries
  db/         Drizzle schema for indexer/service layer
  protocol/   Sui Move protocol objects and state transitions
  shared/     Zod contracts and shared protocol types
  ui/         Shared React UI primitives
```

## Commands

```bash
bun install
bun run typecheck
bun run build
bun run test:chain
bun run build:protocol
bun run test:protocol
bun run dev:api
bun run dev:checkout
bun run dev:dashboard
```

## Testnet Deployment

The Sui Move protocol is published on testnet:

- Package: `0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547`
- Shared `ProtocolConfig`: `0xc157aa52e56e8cb4c6bf685d0efe20266f3a1c424d241cbb5961d504540cfb9a`
- Publish digest: `75mqZBodZBEzZ4p29M6u8t4ufjm26m3os2e9GjgTnN8d`

Deployment metadata is in `deployments/testnet.json`. Runtime overrides are documented in `.env.testnet.example`.

The default testnet chain config uses `0x2::sui::SUI` as the settlement coin and splits it from the connected wallet gas coin so the checkout PTB can be signed and executed immediately on testnet. For real USDC settlement testing, set `SUI_SETTLEMENT_COIN_TYPE` and `SUI_SETTLEMENT_COIN_OBJECT_ID` to a USDC coin object owned by the payer/sponsor flow.

Default local URLs:

- API: `http://localhost:8787`
- Checkout: `http://localhost:5173`
- Dashboard: `http://localhost:5174`

## Product Flow

1. Merchant creates an order through `POST /v1/orders` or `@suitrustpay/sdk`.
2. User opens `/checkout/:orderId`.
3. Checkout fetches supported assets, DEX route quote, protection window, and protocol modules.
4. API builds a payment intent representing token input, DEX-routed USDC settlement, escrow lock, receipt, and reconciliation metadata.
5. User confirms payment and the order becomes `escrowed`.
6. During the protection window, a buyer can open a dispute.
7. Evidence can be submitted as Walrus `blob_id + content_hash`.
8. Dashboard/indexer views expose payment routing, escrow TVL, disputes, webhook events, and reputation profiles.

## Protocol Objects Represented

- `Order`: merchant, buyer, amount, metadata hash, status, protection deadline
- `Escrow<T>`: order ID, USDC amount, buyer, merchant, release time, `Balance<T>` custody
- `Dispute`: refund proposal, jury, votes, state
- `Evidence`: Walrus blob ID, content hash, storage cost
- `ReputationProfile`: merchant, buyer, and juror reputation surfaces

## Protocol Tests

Current Move tests cover:

- Escrow locks a real `Coin<T>` and releases it after the protection window.
- A dispute can submit Walrus evidence, enter voting, resolve in favor of refund, and return the escrowed `Coin<T>`.

Current chain-layer tests cover:

- `packages/chain` builds a real Sui `Transaction` JSON containing `trust_protocol::create_order` and `trust_protocol::lock_escrow<T>` Move calls.

More detail: [protocol architecture](docs/protocol-architecture.md).

## Testnet Runbook

For the hackathon-ready testnet flow, see [docs/hackathon/testnet-runbook.md](docs/hackathon/testnet-runbook.md). It covers local setup, wallet checkout, mock DEX-routed settlement, escrow/dispute operations, and SDK smoke usage against the published testnet package.

## 项目简介（中文）

SuiTrustPay 是 Sui 生态的商户支付托管平台。买家可使用任意 Sui 资产支付，系统通过 DEX 路由自动兑换为 USDC 结算，资金锁定在链上托管合约中。平台支持争议仲裁、Walrus 证据存档、DAO 陪审员投票机制，以及商户 SDK/API 集成。

支付流程：选择资产 → DEX 路由报价 → PTB 构建（兑换 + 托管锁定）→ 买家确认 → 资金进入保护期 → 商户可发货 → 到期自动释放。如有争议，买家可提交 Walrus 存证并发起仲裁。

## Reviewer Flow / 评委操作路径

1. 打开托管结账页面（`/checkout/:orderId`），浏览支持的支付资产
2. 选择支付资产，系统自动构建包含 DEX 兑换 + 托管锁定的 PTB
3. 确认支付后订单进入 `escrowed` 状态，查看保护倒计时
4. 在 Dashboard 中查看订单列表、争议处理和商户统计

## 部署信息

| 组件 | 地址 |
|------|------|
| Package ID | `0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547` |
| Shared ProtocolConfig | `0xc157aa52e56e8cb4c6bf685d0efe20266f3a1c424d241cbb5961d504540cfb9a` |
| Publish Digest | `75mqZBodZBEzZ4p29M6u8t4ufjm26m3os2e9GjgTnN8d` |
| API | `http://localhost:8787`（本地） |
| Checkout | `http://localhost:5173`（本地） |
| Dashboard | `http://localhost:5174`（本地） |

## 链上交易验证

该项目使用以下真实 Sui Testnet 交易进行验证：

| 交易 | Digest | 状态 |
|------|--------|------|
| SUI Transfer | `FrZVaDnCULPp6FW8rWJGM2MHfN7YJkxkzFoXYYMwCpSv` | ✅ Success ([查看](https://testnet.suivision.xyz/txblock/FrZVaDnCULPp6FW8rWJGM2MHfN7YJkxkzFoXYYMwCpSv)) |
| SUI Transfer | `3RrvRuoe9V5TiSskBDktBhU8YatPUwGhihur5U1tvzF2` | ✅ Success ([查看](https://testnet.suivision.xyz/txblock/3RrvRuoe9V5TiSskBDktBhU8YatPUwGhihur5U1tvzF2)) |

