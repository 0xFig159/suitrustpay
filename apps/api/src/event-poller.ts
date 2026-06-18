import { SuiClient, getFullnodeUrl } from "@mysten/sui/client";
import { Database } from "bun:sqlite";
import {
  createId,
  type Dispute,
  type Escrow,
  type Evidence,
  type Order,
  type Payment,
  type ReputationProfile,
  type WebhookEvent,
} from "@suitrustpay/shared";

const WEBHOOK_SECRET =
  process.env.WEBHOOK_SECRET ??
  (() => {
    throw new Error("WEBHOOK_SECRET environment variable is required");
  })();

// ---------------------------------------------------------------------------
// Event payload interfaces (parsedJson shapes from Move events)
// ---------------------------------------------------------------------------

interface OrderCreatedEvent {
  order_id: string;
  external_id: string;
  merchant: string;
  amount_usdc: string; // u64 in atomic units (6 decimal places)
  protection_deadline: string; // u64 ms since epoch
}

interface EscrowLockedEvent {
  order_id: string;
  escrow_id: string;
  external_id: string;
  buyer: string;
  merchant: string;
  amount_usdc: string; // u64 in atomic units
}

interface EscrowReleasedEvent {
  order_id: string;
  escrow_id: string;
  external_id: string;
  merchant: string;
  amount_usdc: string;
}

interface DisputeOpenedEvent {
  dispute_id: string;
  order_id: string;
  escrow_id: string;
  buyer: string;
}

interface EvidenceSubmittedEvent {
  evidence_id: string;
  dispute_id: string;
  submitter: string;
  storage_cost: string; // u64
}

interface VoteCastEvent {
  dispute_id: string;
  juror: string;
  vote: string; // "refund" | "merchant"
}

interface VotingStartedEvent {
  dispute_id: string;
  order_id: string;
}

interface DisputeResolvedEvent {
  dispute_id: string;
  order_id: string;
  refund_wins: boolean;
}

// ---------------------------------------------------------------------------
// Poller config
// ---------------------------------------------------------------------------

const POLL_INTERVAL_MS = 2000;

export interface EventPollerConfig {
  packageId: string;
  network: "testnet" | "mainnet";
  database: Database;
  settlementCurrency?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function atomicToUsdc(value: string): string {
  const n = BigInt(value);
  const whole = n / 1_000_000n;
  const fraction = n % 1_000_000n;
  return `${whole}.${fraction.toString().padStart(6, "0")}`;
}

function timestampMsToIso(ms: string): string {
  return new Date(Number(ms)).toISOString();
}

function signWebhookPayload(payload: string): string {
  const data = new TextEncoder().encode(`${payload}:${WEBHOOK_SECRET}`);
  return Array.from(new Bun.CryptoHasher("sha256").update(data).digest("hex")).join("");
}

// ---------------------------------------------------------------------------
// EventProjection
// ---------------------------------------------------------------------------

interface ProjectionSnapshot {
  version: 2;
  orders: [string, Order][];
  payments: [string, Payment][];
  escrows: [string, Escrow][];
  disputes: [string, Dispute][];
  webhooks: [string, WebhookEvent][];
  orderIdToExternalId: [string, string][];
  disputeIdToApiId: [string, string][];
  escrowIdToApiId: [string, string][];
}

export class EventProjection {
  readonly orders = new Map<string, Order>();
  readonly payments = new Map<string, Payment>();
  readonly escrows = new Map<string, Escrow>();
  readonly disputes = new Map<string, Dispute>();
  readonly webhooks = new Map<string, WebhookEvent>();

  /** Move order_id -> external_id mapping for events that lack external_id. */
  private orderIdToExternalId = new Map<string, string>();

  /** Move dispute_id -> API dispute ID mapping. */
  private disputeIdToApiId = new Map<string, string>();

  /** Move escrow_id -> API escrow ID mapping. */
  private escrowIdToApiId = new Map<string, string>();

  private db: Database | null;
  private isLoaded = false;

  constructor(database?: Database) {
    this.db = database ?? null;
    this.load();
  }

  // ---- Persistence ----

  save(): void {
    if (!this.db) return;
    const snapshot = JSON.stringify({
      version: 2,
      orders: Array.from(this.orders.entries()),
      payments: Array.from(this.payments.entries()),
      escrows: Array.from(this.escrows.entries()),
      disputes: Array.from(this.disputes.entries()),
      webhooks: Array.from(this.webhooks.entries()),
      orderIdToExternalId: Array.from(this.orderIdToExternalId.entries()),
      disputeIdToApiId: Array.from(this.disputeIdToApiId.entries()),
      escrowIdToApiId: Array.from(this.escrowIdToApiId.entries()),
    });
    this.db.query("INSERT OR REPLACE INTO kv (key, value) VALUES ('projection:v2', ?)").run(snapshot);
  }

  load(): void {
    if (this.isLoaded || !this.db) return;
    this.isLoaded = true;
    const row = this.db.query("SELECT value FROM kv WHERE key = 'projection:v2'").get() as { value?: string } | null;
    if (!row?.value) return;
    try {
      const snapshot = JSON.parse(row.value) as ProjectionSnapshot;
      this.restoreMap(this.orders, snapshot.orders);
      this.restoreMap(this.payments, snapshot.payments);
      this.restoreMap(this.escrows, snapshot.escrows);
      this.restoreMap(this.disputes, snapshot.disputes);
      this.restoreMap(this.webhooks, snapshot.webhooks);
      this.restoreMap(this.orderIdToExternalId, snapshot.orderIdToExternalId);
      this.restoreMap(this.disputeIdToApiId, snapshot.disputeIdToApiId);
      this.restoreMap(this.escrowIdToApiId, snapshot.escrowIdToApiId);
    } catch (err) {
      console.error("[EventProjection] Failed to load state:", err instanceof Error ? err.message : String(err));
    }
  }

  private restoreMap<K, V>(map: Map<K, V>, entries: [K, V][]): void {
    map.clear();
    for (const [k, v] of entries) map.set(k, v);
  }

  // ---- Order helpers ----

  insertOrder(order: Order): void {
    this.orders.set(order.id, order);
    this.save();
  }

  // ---- Event handlers ----

  applyOrderCreated(event: OrderCreatedEvent, txDigest: string): void {
    const externalId = event.external_id;
    this.orderIdToExternalId.set(event.order_id, externalId);

    const existing = this.orders.get(externalId);
    if (existing) {
      // Update existing API-created order with on-chain fields
      this.orders.set(externalId, {
        ...existing,
        merchantId: event.merchant,
        amount: atomicToUsdc(event.amount_usdc),
        protectionDeadline: timestampMsToIso(event.protection_deadline),
        txDigest,
      });
    } else {
      // Create a new order record from the event (for orders created directly on-chain)
      this.orders.set(externalId, {
        id: externalId,
        merchantId: event.merchant,
        amount: atomicToUsdc(event.amount_usdc),
        settlementCurrency: "USDC",
        status: "pending",
        checkoutUrl: "",
        protectionWindow: "24h",
        protectionDeadline: timestampMsToIso(event.protection_deadline),
        expiresAt: new Date(Date.now() + 30 * 60 * 1000).toISOString(),
        createdAt: new Date().toISOString(),
        txDigest,
        metadata: {},
      });
    }
    this.save();
  }

  applyEscrowLocked(event: EscrowLockedEvent, txDigest: string): void {
    const externalId = event.external_id;
    this.orderIdToExternalId.set(event.order_id, externalId);
    this.escrowIdToApiId.set(event.escrow_id, event.escrow_id);

    const order = this.orders.get(externalId);
    const amountStr = atomicToUsdc(event.amount_usdc);

    // Create Payment record
    const paymentId = createId("pay");
    const payment: Payment = {
      id: paymentId,
      orderId: externalId,
      inputToken: "USDC",
      inputAmount: amountStr,
      settledAmount: amountStr,
      txDigest,
      payer: event.buyer,
      createdAt: new Date().toISOString(),
    };
    this.payments.set(paymentId, payment);

    // Create Escrow record
    const escrow: Escrow = {
      id: event.escrow_id,
      orderId: externalId,
      amountUsdc: amountStr,
      buyer: event.buyer,
      merchant: event.merchant,
      status: "locked",
      releaseTime: order?.protectionDeadline ?? new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
    };
    this.escrows.set(escrow.id, escrow);

    // Update order
    if (order) {
      this.orders.set(externalId, {
        ...order,
        status: "escrowed",
        txDigest,
        escrowId: escrow.id,
      });
    }

    // Webhook
    this.emitWebhook("order.escrowed", externalId, amountStr);
    this.save();
  }

  applyEscrowReleased(event: EscrowReleasedEvent, _txDigest: string): void {
    const externalId = event.external_id;
    const escrowId = event.escrow_id;
    this.escrowIdToApiId.set(escrowId, escrowId);

    const escrow = this.escrows.get(escrowId);
    if (escrow) {
      this.escrows.set(escrowId, { ...escrow, status: "released" });
    }

    const order = this.orders.get(externalId);
    if (order) {
      this.orders.set(externalId, { ...order, status: "released" });
    }

    this.emitWebhook("order.released", externalId, atomicToUsdc(event.amount_usdc));
    this.save();
  }

  applyDisputeOpened(event: DisputeOpenedEvent, txDigest: string): void {
    const externalId = this.orderIdToExternalId.get(event.order_id) ?? event.order_id;
    this.escrowIdToApiId.set(event.escrow_id, event.escrow_id);

    const disputeId = event.dispute_id;
    this.disputeIdToApiId.set(disputeId, disputeId);

    const dispute: Dispute = {
      id: disputeId,
      orderId: externalId,
      escrowId: event.escrow_id,
      status: "evidence",
      reason: "",
      refundVotes: 0,
      merchantVotes: 0,
      jury: this.defaultJury(),
      evidence: [],
      createdAt: new Date().toISOString(),
    };
    this.disputes.set(disputeId, dispute);

    // Update order
    const order = this.orders.get(externalId);
    if (order) {
      this.orders.set(externalId, {
        ...order,
        status: "disputed",
        txDigest: order.txDigest ?? txDigest,
      });
    }

    // Update escrow
    const escrow = this.escrows.get(event.escrow_id);
    if (escrow) {
      this.escrows.set(event.escrow_id, { ...escrow, status: "disputed" });
    }

    const amount = order?.amount ?? "0";
    this.emitWebhook("order.disputed", externalId, amount);
    this.save();
  }

  applyEvidenceSubmitted(event: EvidenceSubmittedEvent, _txDigest: string): void {
    const disputeId = this.disputeIdToApiId.get(event.dispute_id) ?? event.dispute_id;
    const dispute = this.disputes.get(disputeId);
    if (!dispute) return;

    const evidence: Evidence = {
      id: event.evidence_id,
      disputeId,
      submitter: event.submitter,
      walrusBlobId: "",
      contentHash: "",
      storageCost: event.storage_cost,
      accepted: true,
      createdAt: new Date().toISOString(),
    };

    this.disputes.set(disputeId, {
      ...dispute,
      evidence: [...dispute.evidence, evidence],
    });
    this.save();
  }

  applyVotingStarted(event: VotingStartedEvent, _txDigest: string): void {
    const disputeId = this.disputeIdToApiId.get(event.dispute_id) ?? event.dispute_id;
    const dispute = this.disputes.get(disputeId);
    if (!dispute) return;

    this.disputes.set(disputeId, { ...dispute, status: "voting" });
    this.save();
  }

  applyVoteCast(event: VoteCastEvent, _txDigest: string): void {
    const disputeId = this.disputeIdToApiId.get(event.dispute_id) ?? event.dispute_id;
    const dispute = this.disputes.get(disputeId);
    if (!dispute || dispute.status !== "voting") return;

    this.disputes.set(disputeId, {
      ...dispute,
      refundVotes: dispute.refundVotes + (event.vote === "refund" ? 1 : 0),
      merchantVotes: dispute.merchantVotes + (event.vote === "merchant" ? 1 : 0),
    });
    this.save();
  }

  applyDisputeResolved(event: DisputeResolvedEvent, _txDigest: string): void {
    const disputeId = this.disputeIdToApiId.get(event.dispute_id) ?? event.dispute_id;
    const dispute = this.disputes.get(disputeId);
    if (!dispute) return;

    const externalId = this.orderIdToExternalId.get(event.order_id) ?? dispute.orderId;

    this.disputes.set(disputeId, { ...dispute, status: "resolved" });

    // Update order
    const order = this.orders.get(externalId);
    if (order) {
      this.orders.set(externalId, {
        ...order,
        status: event.refund_wins ? "refunded" : "released",
      });
    }

    // Update escrow
    const escrow = this.escrows.get(dispute.escrowId);
    if (escrow) {
      this.escrows.set(dispute.escrowId, {
        ...escrow,
        status: event.refund_wins ? "refunded" : "released",
      });
    }

    const amount = order?.amount ?? "0";
    this.emitWebhook(
      event.refund_wins ? "order.refunded" : "order.released",
      externalId,
      amount,
    );
    this.save();
  }

  // ---- Direct insert helpers for API-created records ----

  insertPayment(payment: Payment): void {
    this.payments.set(payment.id, payment);
    this.save();
  }

  insertEscrow(escrow: Escrow): void {
    this.escrows.set(escrow.id, escrow);
    this.save();
  }

  insertDispute(dispute: Dispute): void {
    this.disputes.set(dispute.id, dispute);
    this.save();
  }

  /** For createTestnetDaoCase: register the order_id → external_id mapping manually. */
  registerOrderIdMapping(orderId: string, externalId: string): void {
    this.orderIdToExternalId.set(orderId, externalId);
    this.save();
  }

  /** For createTestnetDaoCase: register the dispute_id → API ID mapping manually. */
  registerDisputeIdMapping(disputeId: string, apiId: string): void {
    this.disputeIdToApiId.set(disputeId, apiId);
    this.save();
  }

  // ---- Query accessors ----

  getOrderById(id: string): Order | undefined {
    return this.orders.get(id);
  }

  listOrders(): Order[] {
    return [...this.orders.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  listPayments(): Payment[] {
    return [...this.payments.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  listEscrows(): Escrow[] {
    return [...this.escrows.values()].sort((a, b) => b.releaseTime.localeCompare(a.releaseTime));
  }

  listDisputes(): Dispute[] {
    return [...this.disputes.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  listWebhookEvents(): WebhookEvent[] {
    return [...this.webhooks.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }

  listReputationProfiles(): ReputationProfile[] {
    return [
      {
        owner: "0x9f0f_demo_merchant_escrow_settlement_wallet",
        role: "merchant" as const,
        stake: "2500",
        totalOrders: this.orders.size,
        refundRate: 3.2,
        reputationScore: 94,
      },
      {
        owner: "0xcheckout_demo_payer",
        role: "buyer" as const,
        stake: "0",
        totalOrders: this.payments.size,
        refundRate: 0,
        reputationScore: 88,
      },
      {
        owner: "0xneutral_juror_1",
        role: "juror" as const,
        stake: "500",
        totalOrders: 41,
        refundRate: 0,
        majorityRate: 92,
        reputationScore: 91,
      },
    ];
  }

  // ---- Private helpers ----

  private emitWebhook(type: WebhookEvent["type"], orderId: string, amount: string): void {
    const payload = `${type}:${orderId}:${amount}:USDC`;
    const event: WebhookEvent = {
      id: createId("evt"),
      type,
      orderId,
      amount,
      currency: "USDC",
      signature: signWebhookPayload(payload),
      delivered: false,
      createdAt: new Date().toISOString(),
    };
    this.webhooks.set(event.id, event);
  }

  private defaultJury(): Dispute["jury"] {
    return [
      ...Array.from({ length: 5 }, (_, i) => ({
        address: `0xuser_juror_${i + 1}`,
        role: "buyer" as const,
        reputationScore: 82 - i,
      })),
      ...Array.from({ length: 5 }, (_, i) => ({
        address: `0xmerchant_juror_${i + 1}`,
        role: "merchant" as const,
        reputationScore: 78 - i,
      })),
      { address: "0xneutral_juror_1", role: "neutral" as const, reputationScore: 91 },
    ];
  }
}

// ---------------------------------------------------------------------------
// EventPoller
// ---------------------------------------------------------------------------

type Cursor = { txDigest: string; eventSeq: string };

const EVENT_TYPES = [
  { eventType: "OrderCreated", cursorKey: "cursor:OrderCreated" },
  { eventType: "EscrowLocked", cursorKey: "cursor:EscrowLocked" },
  { eventType: "EscrowReleased", cursorKey: "cursor:EscrowReleased" },
  { eventType: "DisputeOpened", cursorKey: "cursor:DisputeOpened" },
  { eventType: "EvidenceSubmitted", cursorKey: "cursor:EvidenceSubmitted" },
  { eventType: "VotingStarted", cursorKey: "cursor:VotingStarted" },
  { eventType: "VoteCast", cursorKey: "cursor:VoteCast" },
  { eventType: "DisputeResolved", cursorKey: "cursor:DisputeResolved" },
] as const;

export class EventPoller {
  readonly projection: EventProjection;

  private client: SuiClient;
  private pkg: string;
  private db: Database;
  private polling = false;
  private timer: ReturnType<typeof setInterval> | null = null;
  /** Dedup set: "txDigest:eventSeq" */
  private seen = new Set<string>();

  constructor(config: EventPollerConfig) {
    this.client = new SuiClient({ url: getFullnodeUrl(config.network) });
    this.pkg = config.packageId;
    this.db = config.database;
    this.projection = new EventProjection(this.db);
  }

  start(): void {
    if (this.polling) return;
    this.polling = true;

    // Initial poll immediately, then on interval
    this.pollAll();
    this.timer = setInterval(() => this.pollAll(), POLL_INTERVAL_MS);
  }

  stop(): void {
    this.polling = false;
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  // ---- Private: polling logic ----

  private async pollAll(): Promise<void> {
    for (const { eventType, cursorKey } of EVENT_TYPES) {
      try {
        const hasMore = await this.pollEventType(eventType, cursorKey);
        // If hasMore, poll again immediately for this type; otherwise continue
        if (hasMore) {
          // Poll continuously until no more pages
          while (await this.pollEventType(eventType, cursorKey)) {
            // keep pulling
          }
        }
      } catch (err) {
        console.error(`[EventPoller] Error polling ${eventType}:`, err instanceof Error ? err.message : String(err));
      }
    }
  }

  private async pollEventType(eventType: string, cursorKey: string): Promise<boolean> {
    const fullType = `${this.pkg}::trust_protocol::${eventType}`;
    const cursor = this.loadCursor(cursorKey);

    const { data, hasNextPage, nextCursor } = await this.client.queryEvents({
      query: { MoveEventType: fullType },
      cursor,
      order: "ascending",
      limit: 50,
    });

    for (const event of data) {
      const eventSeq = event.id.eventSeq;
      const txDigest = event.id.txDigest;

      if (this.isDuplicate(txDigest, eventSeq)) continue;
      this.markSeen(txDigest, eventSeq);

      const parsed = event.parsedJson as Record<string, unknown>;
      if (!parsed) continue;

      this.applyEvent(eventType, parsed, txDigest);
    }

    if (nextCursor && data.length > 0) {
      this.saveCursor(cursorKey, nextCursor as Cursor);
    }

    return hasNextPage;
  }

  private applyEvent(eventType: string, parsed: Record<string, unknown>, txDigest: string): void {
    switch (eventType) {
      case "OrderCreated":
        this.projection.applyOrderCreated(parsed as unknown as OrderCreatedEvent, txDigest);
        break;
      case "EscrowLocked":
        this.projection.applyEscrowLocked(parsed as unknown as EscrowLockedEvent, txDigest);
        break;
      case "EscrowReleased":
        this.projection.applyEscrowReleased(parsed as unknown as EscrowReleasedEvent, txDigest);
        break;
      case "DisputeOpened":
        this.projection.applyDisputeOpened(parsed as unknown as DisputeOpenedEvent, txDigest);
        break;
      case "EvidenceSubmitted":
        this.projection.applyEvidenceSubmitted(parsed as unknown as EvidenceSubmittedEvent, txDigest);
        break;
      case "VotingStarted":
        this.projection.applyVotingStarted(parsed as unknown as VotingStartedEvent, txDigest);
        break;
      case "VoteCast":
        this.projection.applyVoteCast(parsed as unknown as VoteCastEvent, txDigest);
        break;
      case "DisputeResolved":
        this.projection.applyDisputeResolved(parsed as unknown as DisputeResolvedEvent, txDigest);
        break;
    }
  }

  // ---- Cursor persistence ----

  private loadCursor(key: string): Cursor | null {
    const row = this.db.query("SELECT value FROM kv WHERE key = ?").get(key) as { value?: string } | null;
    if (!row?.value) return null;
    try {
      return JSON.parse(row.value) as Cursor;
    } catch {
      return null;
    }
  }

  private saveCursor(key: string, cursor: Cursor): void {
    this.db.query("INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)").run(key, JSON.stringify(cursor));
  }

  // ---- Dedup ----

  private isDuplicate(txDigest: string, eventSeq: string): boolean {
    return this.seen.has(`${txDigest}:${eventSeq}`);
  }

  private markSeen(txDigest: string, eventSeq: string): void {
    this.seen.add(`${txDigest}:${eventSeq}`);
  }
}

// ---- Singleton ----

let pollerInstance: EventPoller | null = null;

export function getEventPoller(): EventPoller | null {
  return pollerInstance;
}

export function createEventPoller(config: EventPollerConfig): EventPoller {
  if (pollerInstance) return pollerInstance;
  pollerInstance = new EventPoller(config);
  return pollerInstance;
}
