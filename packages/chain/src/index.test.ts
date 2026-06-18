import { describe, expect, test } from "bun:test";
import type { Order, Quote } from "@suitrustpay/shared";
import { buildPaymentIntent, createQuote, decodeTransactionJson } from "./index";

const order: Order = {
  id: "ord_test",
  merchantId: "mch_test",
  amount: "10.00",
  settlementCurrency: "USDC",
  status: "pending",
  checkoutUrl: "http://localhost:5173/checkout/ord_test",
  protectionWindow: "24h",
  protectionDeadline: "2026-05-19T00:00:00.000Z",
  expiresAt: "2026-05-18T00:30:00.000Z",
  createdAt: "2026-05-18T00:00:00.000Z",
  metadata: { sku: "test" },
};

const quote: Quote = {
  id: "qt_test",
  orderId: "ord_test",
  inputToken: "USDC",
  targetToken: "USDC",
  inputAmount: "10.000000",
  targetAmount: "10.00",
  minimumOutput: "9.95",
  slippageBps: 50,
  route: ["USDC", "Escrow Vault"],
  routePlan: {
    id: "route_test",
    provider: {
      id: "mock-sui-dex-router",
      name: "Mock Sui DEX Router",
      kind: "mock",
    },
    legs: [],
    path: ["USDC"],
    priceImpactBps: 0,
    estimatedGasMist: "18000000",
    executionPlan: [
      { kind: "take-input", label: "Collect payer USDC coin" },
      {
        kind: "escrow",
        label: "Lock settled USDC in merchant escrow",
        module: "trust_protocol::lock_escrow",
      },
      {
        kind: "receipt",
        label: "Mint buyer receipt and duplicate-payment guard",
        module: "payment_registry::register",
      },
      {
        kind: "index",
        label: "Index order for disputes, evidence, and reputation",
        module: "settlement_executor::index",
      },
    ],
  },
  provider: {
    id: "mock-sui-dex-router",
    name: "Mock Sui DEX Router",
    kind: "mock",
  },
  priceImpactBps: 0,
  estimatedGasMist: "18000000",
  executionPlan: [
    { kind: "take-input", label: "Collect payer USDC coin" },
    {
      kind: "escrow",
      label: "Lock settled USDC in merchant escrow",
      module: "trust_protocol::lock_escrow",
    },
    {
      kind: "receipt",
      label: "Mint buyer receipt and duplicate-payment guard",
      module: "payment_registry::register",
    },
    {
      kind: "index",
      label: "Index order for disputes, evidence, and reputation",
      module: "settlement_executor::index",
    },
  ],
  expiresAt: "2026-05-18T00:02:00.000Z",
  gasSponsored: true,
};

describe("SuiTrustPay PTB builder", () => {
  test("builds create_order and lock_escrow Move calls", () => {
    const intent = buildPaymentIntent(order, quote);
    const decoded = decodeTransactionJson(intent.transactionBytes) as {
      transactions: Array<{ kind: string; target: string; typeArguments: string[] }>;
    };

    expect(intent.transactionKind).toBe("sui-transaction-json");
    expect(intent.moveCalls).toEqual([
      "0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547::trust_protocol::create_order",
      "0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547::trust_protocol::lock_escrow<0x2::sui::SUI>",
    ]);
    expect(decoded.transactions.map((transaction) => transaction.kind)).toEqual([
      "SplitCoins",
      "MoveCall",
      "MoveCall",
      "TransferObjects",
    ]);
    expect(decoded.transactions[1]?.target).toContain("trust_protocol::create_order");
    expect(decoded.transactions[2]?.target).toContain("trust_protocol::lock_escrow");
    expect(decoded.transactions[2]?.typeArguments).toEqual(["0x2::sui::SUI"]);
    expect(intent.provider).toEqual(quote.provider);
    expect(intent.estimatedGasMist).toBe("18000000");
    expect(intent.executionPlan.map((step) => step.kind)).toEqual(["take-input", "escrow", "receipt", "index"]);
  });

  test("quotes a DEX route with provider, impact, gas, and execution plan", () => {
    const dexQuote = createQuote(order, {
      orderId: order.id,
      inputToken: "SUI",
      slippageBps: 75,
    });

    expect(dexQuote.provider).toEqual({
      id: "mock-sui-dex-router",
      name: "Mock Sui DEX Router",
      kind: "mock",
    });
    expect(dexQuote.route).toEqual(["SUI", "USDC", "Escrow Vault"]);
    expect(dexQuote.routePlan.legs).toEqual([
      {
        protocol: "Cetus Concentrated Liquidity",
        poolId: "cetus-sui-usdc-testnet",
        fromToken: "SUI",
        toToken: "USDC",
        expectedInput: dexQuote.inputAmount,
        expectedOutput: "10.00",
        feeBps: 5,
      },
    ]);
    expect(dexQuote.priceImpactBps).toBeGreaterThan(0);
    expect(dexQuote.estimatedGasMist).toBe("33000000");
    expect(dexQuote.minimumOutput).toBe("9.93");
    expect(dexQuote.executionPlan.map((step) => step.kind)).toEqual([
      "take-input",
      "swap",
      "escrow",
      "receipt",
      "index",
    ]);
  });
});
