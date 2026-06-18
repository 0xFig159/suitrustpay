import { zValidator } from "@hono/zod-validator";
import {
  buildPaymentIntentAsync,
  chainEnvironmentFromEnv,
  createQuoteAsync,
  isQuoteExpired,
  mockDexQuoteProvider,
} from "@suitrustpay/chain";
import {
  confirmPaymentSchema,
  castVoteSchema,
  createDisputeSchema,
  createOrderSchema,
  quoteRequestSchema,
  resolveDisputeSchema,
  startVotingSchema,
  submitEvidenceSchema,
  supportedTokens,
  walrusUploadSchema,
  addToBlacklistSchema,
  removeFromBlacklistSchema,
} from "@suitrustpay/shared";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { createEventPoller, getEventPoller } from "./event-poller";
import { requireAdmin, requireAuth } from "./auth";
import {
  castVote,
  confirmPayment,
  createDispute,
  createOrder,
  createTestnetDaoCase,
  getOrder,
  getQuote,
  listDisputes,
  listEscrows,
  listOrders,
  listPayments,
  listReputationProfiles,
  listWebhookEvents,
  resolveDispute,
  saveQuote,
  seedMerchant,
  startVoting,
  submitEvidence,
  isBlacklisted,
  addToBlacklist,
  removeFromBlacklist,
  listBlacklisted,
} from "./store";
import { uploadEvidenceToWalrus } from "./walrus";

const app = new Hono();
const chainEnvironment = chainEnvironmentFromEnv(process.env);

app.use("*", cors());

app.get("/health", (c) => c.json({ ok: true, service: "suitrustpay-api" }));

app.post("/v1/orders", zValidator("json", createOrderSchema), requireAuth(), (c) => {
  const input = c.req.valid("json");
  return c.json(
    createOrder({
      amount: input.amount,
      merchantId: input.merchantId,
      protectionWindow: input.protectionWindow,
      metadata: input.metadata,
    }),
    201,
  );
});

app.get("/v1/orders", requireAuth(), (c) => c.json(listOrders()));

app.get("/v1/orders/:id", requireAuth(), (c) => {
  const order = getOrder(c.req.param("id") ?? "");
  if (!order) {
    return c.json({ message: "Order not found" }, 404);
  }
  return c.json(order);
});

app.post("/v1/quotes", zValidator("json", quoteRequestSchema), requireAuth(), async (c) => {
  const input = c.req.valid("json");
  const order = getOrder(input.orderId);
  if (!order) {
    return c.json({ message: "Order not found" }, 404);
  }
  if (order.status !== "pending") {
    return c.json({ message: `Order is ${order.status}` }, 409);
  }
  return c.json(saveQuote(await createQuoteAsync(order, input, process.env)), 201);
});

app.post("/v1/payments/intent", zValidator("json", quoteRequestSchema), requireAuth(), async (c) => {
  const input = c.req.valid("json");
  const order = getOrder(input.orderId);
  if (!order) {
    return c.json({ message: "Order not found" }, 404);
  }
  if (input.payer && isBlacklisted(input.payer)) {
    return c.json({ message: "Payer address is restricted" }, 403);
  }
  const quote = saveQuote(await createQuoteAsync(order, input, process.env));
  return c.json(
    await buildPaymentIntentAsync(order, quote, {
      ...chainEnvironment,
      payerAddress: input.payer ?? chainEnvironment.payerAddress,
    }),
    201,
  );
});

app.post("/v1/payments/confirm", zValidator("json", confirmPaymentSchema), requireAuth(), (c) => {
  const input = c.req.valid("json");
  const quote = getQuote(input.quoteId);
  if (!quote) {
    return c.json({ message: "Quote not found" }, 404);
  }
  if (isQuoteExpired(quote)) {
    return c.json({ message: "Quote expired" }, 409);
  }
  if (isBlacklisted(input.payer)) {
    return c.json({ message: "Payer address is restricted" }, 403);
  }
  return c.json(confirmPayment(input, quote), 201);
});

app.get("/v1/payments", requireAuth(), (c) => c.json(listPayments()));

app.get("/v1/escrows", requireAuth(), (c) => c.json(listEscrows()));

app.post("/v1/disputes", zValidator("json", createDisputeSchema), requireAuth(), (c) => {
  try {
    return c.json(createDispute(c.req.valid("json")), 201);
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Unable to create dispute" }, 400);
  }
});

app.get("/v1/disputes", requireAuth(), (c) => c.json(listDisputes()));

app.post("/v1/dao/testnet-case", requireAuth(), (c) => c.json(createTestnetDaoCase(), 201));

app.post("/v1/evidence", zValidator("json", submitEvidenceSchema), requireAuth(), (c) => {
  try {
    return c.json(submitEvidence(c.req.valid("json")), 201);
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Unable to submit evidence" }, 400);
  }
});

app.post("/v1/walrus/upload", zValidator("json", walrusUploadSchema), requireAuth(), async (c) => {
  try {
    const result = await uploadEvidenceToWalrus(c.req.valid("json"));
    return c.json(result, 201);
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Unable to upload evidence to Walrus" }, 400);
  }
});

app.post("/v1/disputes/start-voting", zValidator("json", startVotingSchema), requireAuth(), (c) => {
  try {
    return c.json(startVoting(c.req.valid("json")));
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Unable to start voting" }, 400);
  }
});

app.post("/v1/disputes/vote", zValidator("json", castVoteSchema), requireAuth(), (c) => {
  try {
    return c.json(castVote(c.req.valid("json")));
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Unable to cast vote" }, 400);
  }
});

app.post("/v1/disputes/resolve", zValidator("json", resolveDisputeSchema), requireAuth(), (c) => {
  try {
    return c.json(resolveDispute(c.req.valid("json")));
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Unable to resolve dispute" }, 400);
  }
});

app.get("/v1/webhooks/events", requireAuth(), (c) => c.json(listWebhookEvents()));

app.post("/v1/blacklist", zValidator("json", addToBlacklistSchema), requireAdmin(), (c) => {
  const { address } = c.req.valid("json");
  if (isBlacklisted(address)) {
    return c.json({ message: "Address already blacklisted" }, 409);
  }
  addToBlacklist(address);
  return c.json({ address, action: "added" }, 201);
});

app.delete("/v1/blacklist", zValidator("json", removeFromBlacklistSchema), requireAdmin(), (c) => {
  const { address } = c.req.valid("json");
  if (!isBlacklisted(address)) {
    return c.json({ message: "Address not blacklisted" }, 404);
  }
  removeFromBlacklist(address);
  return c.json({ address, action: "removed" });
});

app.get("/v1/blacklist", requireAdmin(), (c) => c.json({ addresses: listBlacklisted() }));

app.get("/v1/checkout/config", (c) =>
  c.json({
    settlementCurrency: "USDC",
    supportedTokens,
    sponsoredTransactions: false,
    dexProviders: [mockDexQuoteProvider.provider],
    protectionWindows: ["15m", "1h", "24h", "72h"],
    protocolModules: [
      "Order Registry",
      "Escrow Vault",
      "Payment Registry",
      "Dispute Court",
      "Jury Pool",
      "Reputation Layer",
      "Settlement Executor",
    ],
    chain: {
      network: chainEnvironment.network,
      protocolPackageId: chainEnvironment.protocolPackageId,
      protocolConfigObjectId: chainEnvironment.protocolConfigObjectId,
      blacklistObjectId: chainEnvironment.blacklistObjectId,
      settlementCoinType: chainEnvironment.settlementCoinType,
      payerAddress: chainEnvironment.payerAddress,
    },
  }),
);

app.get("/v1/dashboard/summary", requireAuth(), (c) => {
  const orders = listOrders();
  const payments = listPayments();
  const escrowList = listEscrows();
  const disputeList = listDisputes();
  const escrowedVolume = payments.reduce((total, payment) => total + Number(payment.settledAmount), 0);
  return c.json({
    merchant: seedMerchant,
    totalOrders: orders.length,
    escrowedOrders: orders.filter((order) => order.status === "escrowed").length,
    disputedOrders: orders.filter((order) => order.status === "disputed").length,
    escrowedVolume: escrowedVolume.toFixed(2),
    orders,
    payments,
    escrows: escrowList,
    disputes: disputeList,
    reputation: listReputationProfiles(),
    webhooks: listWebhookEvents(),
  });
});

// ---- Startup: create and start the EventPoller ----

const port = Number(process.env.PORT ?? 8787);

const persistenceMode = process.env.SUITRUSTPAY_PERSISTENCE ?? "sqlite";
const databasePath = process.env.SUITRUSTPAY_DB_PATH ?? ".suitrustpay/testnet.sqlite";

function getOrCreateDatabase(): import("bun:sqlite").Database | undefined {
  if (persistenceMode !== "sqlite") return undefined;
  const dir = databasePath.includes("/")
    ? databasePath.slice(0, databasePath.lastIndexOf("/"))
    : ".";
  if (dir && dir !== ".") {
    const fs = require("node:fs") as typeof import("node:fs");
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new (require("bun:sqlite").Database)(databasePath);
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  return db;
}

const database = getOrCreateDatabase();

if (database) {
  const poller = createEventPoller({
    packageId: chainEnvironment.protocolPackageId,
    network: chainEnvironment.network,
    database,
  });
  poller.start();
  console.log(`EventPoller started, polling ${chainEnvironment.protocolPackageId} on ${chainEnvironment.network}`);

  // Seed orders into projection if empty (must run after poller creation)
  if (poller.projection.orders.size === 0) {
    createOrder({ amount: 10, protectionWindow: "15m", metadata: { plan: "ai-api" } });
    createOrder({ amount: 49, protectionWindow: "24h", metadata: { plan: "saas" } });
  }
}

const server = Bun.serve({
  port,
  fetch: app.fetch,
});

console.log(`SuiTrustPay API listening on ${server.url}`);
