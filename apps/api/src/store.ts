import { Database } from "bun:sqlite";
import {
  createId,
  type CastVoteInput,
  type CreateDisputeInput,
  type Dispute,
  type Escrow,
  type Evidence,
  type Merchant,
  type Order,
  type Payment,
  type Quote,
  type ReputationProfile,
  type ResolveDisputeInput,
  type StartVotingInput,
  type SubmitEvidenceInput,
  type WebhookEvent,
} from "@suitrustpay/shared";
import { getEventPoller } from "./event-poller";

const checkoutBaseUrl = process.env.CHECKOUT_BASE_URL ?? "http://localhost:5173";

export const seedMerchant: Merchant = {
  id: "mch_demo",
  name: "SuiTrustPay Demo Merchant",
  walletAddress: "0x9f0f_demo_merchant_escrow_settlement_wallet",
  webhookUrl: "https://merchant.example/webhooks/suitrustpay",
  apiKeyPreview: "sk_live_...demo",
};

const quotes = new Map<string, Quote>();
const blacklistedAddresses = new Set<string>();

const persistenceMode = process.env.SUITRUSTPAY_PERSISTENCE ?? "sqlite";
const databasePath = process.env.SUITRUSTPAY_DB_PATH ?? ".suitrustpay/testnet.sqlite";
const database = persistenceMode === "sqlite" ? openDatabase(databasePath) : undefined;

const protectionDurationsMs: Record<string, number> = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "24h": 24 * 60 * 60 * 1000,
  "72h": 72 * 60 * 60 * 1000,
};

// ---- Order creation (inserts into EventPoller projection) ----

export function createOrder(input: {
  amount: number;
  merchantId?: string;
  protectionWindow: "15m" | "1h" | "24h" | "72h";
  metadata: Record<string, string>;
}): Order {
  const id = createId("ord");
  const now = new Date();
  const protectionDeadline = new Date(now.getTime() + protectionDurationsMs[input.protectionWindow]);
  const order: Order = {
    id,
    merchantId: input.merchantId ?? seedMerchant.id,
    amount: input.amount.toFixed(2),
    settlementCurrency: "USDC",
    status: "pending",
    checkoutUrl: `${checkoutBaseUrl}/checkout/${id}`,
    protectionWindow: input.protectionWindow,
    protectionDeadline: protectionDeadline.toISOString(),
    expiresAt: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
    createdAt: now.toISOString(),
    metadata: input.metadata,
  };

  const poller = getEventPoller();
  if (poller) {
    poller.projection.insertOrder(order);
  }

  persistState();
  return order;
}

// ---- Quotes (off-chain) ----

export function saveQuote(quote: Quote): Quote {
  quotes.set(quote.id, quote);
  const order = getOrder(quote.orderId);
  if (order) {
    const poller = getEventPoller();
    if (poller) {
      poller.projection.orders.set(order.id, { ...order, quoteId: quote.id });
    }
  }
  persistState();
  return quote;
}

export function getQuote(id: string): Quote | undefined {
  return quotes.get(id);
}

// ---- Projection accessors (delegate to EventPoller) ----

function requireProjection() {
  const poller = getEventPoller();
  if (!poller) throw new Error("EventPoller not initialized");
  return poller.projection;
}

export function getOrder(id: string): Order | undefined {
  const poller = getEventPoller();
  if (!poller) return undefined;
  return poller.projection.getOrderById(id);
}

export function listOrders(): Order[] {
  try { return requireProjection().listOrders(); } catch { return []; }
}

export function listPayments(): Payment[] {
  try { return requireProjection().listPayments(); } catch { return []; }
}

export function listEscrows(): Escrow[] {
  try { return requireProjection().listEscrows(); } catch { return []; }
}

export function listDisputes(): Dispute[] {
  try { return requireProjection().listDisputes(); } catch { return []; }
}

export function listWebhookEvents(): WebhookEvent[] {
  try { return requireProjection().listWebhookEvents(); } catch { return []; }
}

export function listReputationProfiles(): ReputationProfile[] {
  try { return requireProjection().listReputationProfiles(); } catch { return []; }
}

// ---- Stub mutators (existing API shape kept, on-chain PTB should drive state) ----

export function confirmPayment(
  input: { orderId: string; quoteId: string; payer: string; txDigest?: string },
  quote: Quote,
): Payment {
  // Legacy stub: returns a mock payment. Real state comes from on-chain EscrowLocked events.
  const payment: Payment = {
    id: createId("pay"),
    orderId: input.orderId,
    inputToken: quote.inputToken,
    inputAmount: quote.inputAmount,
    settledAmount: quote.targetAmount,
    txDigest: input.txDigest ?? `0x${createId("tx").replace("tx_", "")}`,
    payer: input.payer,
    createdAt: new Date().toISOString(),
  };
  return payment;
}

export function createDispute(input: CreateDisputeInput): Dispute {
  const order = getOrder(input.orderId);
  if (!order || !order.escrowId) {
    throw new Error("Escrowed order not found");
  }
  const dispute: Dispute = {
    id: createId("dsp"),
    orderId: order.id,
    escrowId: order.escrowId,
    status: "evidence",
    reason: input.reason,
    refundVotes: 0,
    merchantVotes: 0,
    jury: [
      ...Array.from({ length: 5 }, (_, index) => ({
        address: `0xuser_juror_${index + 1}`,
        role: "buyer" as const,
        reputationScore: 82 - index,
      })),
      ...Array.from({ length: 5 }, (_, index) => ({
        address: `0xmerchant_juror_${index + 1}`,
        role: "merchant" as const,
        reputationScore: 78 - index,
      })),
      { address: "0xneutral_juror_1", role: "neutral" as const, reputationScore: 91 },
    ],
    evidence: [],
    createdAt: new Date().toISOString(),
  };

  const poller = getEventPoller();
  if (poller) {
    poller.projection.insertDispute(dispute);
    poller.projection.orders.set(order.id, { ...order, status: "disputed" });
    if (order.escrowId) {
      const escrow = poller.projection.escrows.get(order.escrowId);
      if (escrow) {
        poller.projection.escrows.set(order.escrowId, { ...escrow, status: "disputed" });
      }
    }
  }

  return dispute;
}

export function submitEvidence(input: SubmitEvidenceInput): Evidence {
  const poller = getEventPoller();
  const dispute = poller?.projection.disputes.get(input.disputeId);
  if (!dispute) {
    throw new Error("Dispute not found");
  }
  const evidence: Evidence = {
    id: createId("evd"),
    disputeId: input.disputeId,
    submitter: input.submitter,
    walrusBlobId: input.walrusBlobId,
    contentHash: input.contentHash,
    storageCost: input.storageCost,
    accepted: true,
    createdAt: new Date().toISOString(),
  };
  poller!.projection.disputes.set(dispute.id, { ...dispute, evidence: [...dispute.evidence, evidence] });
  return evidence;
}

export function startVoting(input: StartVotingInput): Dispute {
  const poller = getEventPoller();
  const dispute = poller?.projection.disputes.get(input.disputeId);
  if (!dispute) throw new Error("Dispute not found");
  if (dispute.status !== "evidence") throw new Error(`Dispute is ${dispute.status}`);
  const updated = { ...dispute, status: "voting" as const };
  poller!.projection.disputes.set(dispute.id, updated);
  return updated;
}

export function castVote(input: CastVoteInput): Dispute {
  const poller = getEventPoller();
  const dispute = poller?.projection.disputes.get(input.disputeId);
  if (!dispute) throw new Error("Dispute not found");
  if (dispute.status !== "voting") throw new Error(`Dispute is ${dispute.status}`);
  if (!dispute.jury.some((j) => j.address === input.juror)) throw new Error("Juror is not assigned to this dispute");
  const updated = {
    ...dispute,
    refundVotes: dispute.refundVotes + (input.vote === "refund" ? 1 : 0),
    merchantVotes: dispute.merchantVotes + (input.vote === "merchant" ? 1 : 0),
  };
  poller!.projection.disputes.set(dispute.id, updated);
  return updated;
}

export function resolveDispute(input: ResolveDisputeInput): Dispute {
  const poller = getEventPoller();
  const dispute = poller?.projection.disputes.get(input.disputeId);
  if (!dispute) throw new Error("Dispute not found");
  if (dispute.status !== "voting") throw new Error(`Dispute is ${dispute.status}`);
  const order = getOrder(dispute.orderId);
  if (!order?.escrowId) throw new Error("Escrowed order not found");
  const refundWins = dispute.refundVotes > dispute.merchantVotes;
  const updated = { ...dispute, status: "resolved" as const };
  poller!.projection.disputes.set(dispute.id, updated);

  const escrow = poller!.projection.escrows.get(order.escrowId);
  if (escrow) {
    poller!.projection.escrows.set(order.escrowId, {
      ...escrow,
      status: refundWins ? "refunded" : "released",
    });
  }
  poller!.projection.orders.set(order.id, { ...order, status: refundWins ? "refunded" : "released" });
  return updated;
}

// ---- Testnet DAO case (inserts directly into projection) ----

export function createTestnetDaoCase(): Dispute {
  const order = createOrder({
    amount: 3,
    protectionWindow: "15m",
    metadata: { source: "dao-court", caseType: "testnet-dispute" },
  });

  const poller = getEventPoller();
  if (!poller) throw new Error("EventPoller not initialized");

  const payment: Payment = {
    id: createId("pay"),
    orderId: order.id,
    inputToken: "SUI",
    inputAmount: "0.714286",
    settledAmount: order.amount,
    txDigest: `0xtestnet_${createId("tx").replace("tx_", "")}`,
    payer: "0xbuyer_testnet_dao_case",
    createdAt: new Date().toISOString(),
  };
  const escrow: Escrow = {
    id: createId("esc"),
    orderId: order.id,
    amountUsdc: order.amount,
    buyer: payment.payer,
    merchant: seedMerchant.walletAddress,
    status: "disputed",
    releaseTime: order.protectionDeadline,
  };

  poller.projection.insertPayment(payment);
  poller.projection.insertEscrow(escrow);
  poller.projection.orders.set(order.id, {
    ...order,
    status: "escrowed",
    txDigest: payment.txDigest,
    escrowId: escrow.id,
  });

  return createDispute({
    orderId: order.id,
    buyer: payment.payer,
    reason: "Buyer opened a refund proposal for an undelivered testnet service.",
  });
}

// ---- Blacklist ----

export function isBlacklisted(address: string): boolean {
  return blacklistedAddresses.has(address);
}

export function addToBlacklist(address: string): void {
  blacklistedAddresses.add(address);
  persistState();
}

export function removeFromBlacklist(address: string): boolean {
  const removed = blacklistedAddresses.delete(address);
  persistState();
  return removed;
}

export function listBlacklisted(): string[] {
  return [...blacklistedAddresses].sort();
}

// ---- Persistence (quotes + blacklist only) ----

function openDatabase(path: string): Database {
  const dir = path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".";
  if (dir && dir !== ".") {
    const fs = require("node:fs") as typeof import("node:fs");
    fs.mkdirSync(dir, { recursive: true });
  }
  const db = new Database(path);
  db.exec("CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  return db;
}

function persistState(): void {
  if (!database) return;
  const snapshot = JSON.stringify({
    quotes: [...quotes.values()],
    blacklistedAddresses: [...blacklistedAddresses],
  });
  database.query("INSERT OR REPLACE INTO kv (key, value) VALUES ('state', ?)").run(snapshot);
}

function loadState(): void {
  if (!database) return;
  const row = database.query("SELECT value FROM kv WHERE key = 'state'").get() as { value?: string } | null;
  if (!row?.value) return;
  const snapshot = JSON.parse(row.value) as {
    quotes: Quote[];
    blacklistedAddresses: string[];
  };
  for (const q of snapshot.quotes ?? []) quotes.set(q.id, q);
  for (const addr of snapshot.blacklistedAddresses ?? []) blacklistedAddresses.add(addr);
}

// ---- Module initialization ----

loadState();
