import {
  addToBlacklistSchema,
  castVoteSchema,
  confirmPaymentSchema,
  createOrderSchema,
  createDisputeSchema,
  disputeSchema,
  escrowSchema,
  orderSchema,
  paymentIntentSchema,
  paymentSchema,
  quoteRequestSchema,
  quoteSchema,
  removeFromBlacklistSchema,
  resolveDisputeSchema,
  startVotingSchema,
  submitEvidenceSchema,
  evidenceSchema,
  webhookEventSchema,
  walrusUploadResultSchema,
  walrusUploadSchema,
  type AddToBlacklistInput,
  type CastVoteInput,
  type ConfirmPaymentInput,
  type CreateDisputeInput,
  type CreateOrderInput,
  type Dispute,
  type Escrow,
  type Evidence,
  type Order,
  type Payment,
  type PaymentIntent,
  type Quote,
  type QuoteRequest,
  type RemoveFromBlacklistInput,
  type ResolveDisputeInput,
  type StartVotingInput,
  type SubmitEvidenceInput,
  type TokenSymbol,
  type WalrusUploadInput,
  type WalrusUploadResult,
  type WebhookEvent,
} from "@suitrustpay/shared";

export type TrustPayEnvironment = "local" | "testnet";

export interface TrustPayOptions {
  apiKey: string;
  environment?: TrustPayEnvironment;
  baseUrl?: string;
}

export interface CheckoutSession {
  order: Order;
  checkoutUrl: string;
  expiresAt: string;
}

export interface CheckoutConfig {
  settlementCurrency: "USDC";
  supportedTokens: TokenSymbol[];
  sponsoredTransactions: boolean;
  protectionWindows: string[];
  protocolModules: string[];
  dexProviders: Array<{ id: string; name: string; kind: string }>;
  chain: {
    network: "testnet" | "mainnet";
    protocolPackageId: string;
    protocolConfigObjectId: string;
    blacklistObjectId: string;
    settlementCoinType: string;
    payerAddress: string;
  };
}

export interface DashboardSummary {
  totalOrders: number;
  escrowedOrders: number;
  disputedOrders: number;
  escrowedVolume: string;
  orders: Order[];
  payments: Payment[];
  escrows: Escrow[];
  disputes: Dispute[];
  webhooks: WebhookEvent[];
}

export class TrustPay {
  readonly checkout: {
    createSession: (input: CreateOrderInput) => Promise<CheckoutSession>;
    config: () => Promise<CheckoutConfig>;
  };

  readonly orders: {
    create: (input: CreateOrderInput) => Promise<Order>;
    list: () => Promise<Order[]>;
    retrieve: (id: string) => Promise<Order>;
  };

  readonly quotes: {
    create: (input: QuoteRequest) => Promise<Quote>;
  };

  readonly payments: {
    createIntent: (input: QuoteRequest) => Promise<PaymentIntent>;
    confirm: (input: ConfirmPaymentInput) => Promise<Payment>;
    list: () => Promise<Payment[]>;
  };

  readonly disputes: {
    create: (input: CreateDisputeInput) => Promise<Dispute>;
    list: () => Promise<Dispute[]>;
    submitEvidence: (input: SubmitEvidenceInput) => Promise<Evidence>;
    startVoting: (input: StartVotingInput) => Promise<Dispute>;
    castVote: (input: CastVoteInput) => Promise<Dispute>;
    resolve: (input: ResolveDisputeInput) => Promise<Dispute>;
  };

  readonly escrows: {
    list: () => Promise<Escrow[]>;
  };

  readonly webhooks: {
    listEvents: () => Promise<WebhookEvent[]>;
  };

  readonly walrus: {
    uploadEvidence: (input: WalrusUploadInput) => Promise<WalrusUploadResult>;
  };

  readonly dashboard: {
    summary: () => Promise<DashboardSummary>;
  };

  readonly dao: {
    createTestnetCase: () => Promise<Dispute>;
  };

  readonly blacklist: {
    add: (input: AddToBlacklistInput) => Promise<{ address: string; action: string }>;
    remove: (input: RemoveFromBlacklistInput) => Promise<{ address: string; action: string }>;
    list: () => Promise<{ addresses: string[] }>;
  };

  private readonly apiKey: string;
  private readonly baseUrl: string;

  constructor(options: TrustPayOptions) {
    this.apiKey = options.apiKey;
    this.baseUrl = options.baseUrl ?? baseUrlForEnvironment(options.environment ?? "local");
    this.checkout = {
      createSession: async (input) => {
        const order = await this.orders.create(input);
        return { order, checkoutUrl: order.checkoutUrl, expiresAt: order.expiresAt };
      },
      config: () => this.get("/v1/checkout/config", checkoutConfigSchema),
    };
    this.orders = {
      create: (input) => this.post("/v1/orders", createOrderSchema.parse(input), orderSchema),
      list: () => this.get("/v1/orders", orderSchema.array()),
      retrieve: (id) => this.get(`/v1/orders/${id}`, orderSchema),
    };
    this.quotes = {
      create: (input) => this.post("/v1/quotes", quoteRequestSchema.parse(input), quoteSchema),
    };
    this.payments = {
      createIntent: (input) => this.post("/v1/payments/intent", quoteRequestSchema.parse(input), paymentIntentSchema),
      confirm: (input) => this.post("/v1/payments/confirm", confirmPaymentSchema.parse(input), paymentSchema),
      list: () => this.get("/v1/payments", paymentSchema.array()),
    };
    this.disputes = {
      create: (input) => this.post("/v1/disputes", createDisputeSchema.parse(input), disputeSchema),
      list: () => this.get("/v1/disputes", disputeSchema.array()),
      submitEvidence: (input) => this.post("/v1/evidence", submitEvidenceSchema.parse(input), evidenceSchema),
      startVoting: (input) => this.post("/v1/disputes/start-voting", startVotingSchema.parse(input), disputeSchema),
      castVote: (input) => this.post("/v1/disputes/vote", castVoteSchema.parse(input), disputeSchema),
      resolve: (input) => this.post("/v1/disputes/resolve", resolveDisputeSchema.parse(input), disputeSchema),
    };
    this.escrows = {
      list: () => this.get("/v1/escrows", escrowSchema.array()),
    };
    this.webhooks = {
      listEvents: () => this.get("/v1/webhooks/events", webhookEventSchema.array()),
    };
    this.walrus = {
      uploadEvidence: (input) => this.post("/v1/walrus/upload", walrusUploadSchema.parse(input), walrusUploadResultSchema),
    };
    this.dashboard = {
      summary: () => this.get("/v1/dashboard/summary", dashboardSummarySchema),
    };
    this.dao = {
      createTestnetCase: () => this.post("/v1/dao/testnet-case", {}, disputeSchema),
    };
    this.blacklist = {
      add: (input) => this.post("/v1/blacklist", addToBlacklistSchema.parse(input), blacklistActionSchema),
      remove: (input) => this.del("/v1/blacklist", removeFromBlacklistSchema.parse(input), blacklistActionSchema),
      list: () => this.get("/v1/blacklist", blacklistAddressesSchema),
    };
  }

  private async get<T>(path: string, schema: { parse: (value: unknown) => T }): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      headers: this.headers(),
    });
    return this.parseResponse(response, schema);
  }

  private async post<T>(
    path: string,
    body: unknown,
    schema: { parse: (value: unknown) => T },
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: {
        ...this.headers(),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return this.parseResponse(response, schema);
  }

  private async del<T>(
    path: string,
    body: unknown,
    schema: { parse: (value: unknown) => T },
  ): Promise<T> {
    const response = await fetch(`${this.baseUrl}${path}`, {
      method: "DELETE",
      headers: {
        ...this.headers(),
        "content-type": "application/json",
      },
      body: JSON.stringify(body),
    });
    return this.parseResponse(response, schema);
  }

  private headers(): HeadersInit {
    return {
      authorization: `Bearer ${this.apiKey}`,
      "x-suitrustpay-version": "2026-05-testnet",
    };
  }

  private async parseResponse<T>(
    response: Response,
    schema: { parse: (value: unknown) => T },
  ): Promise<T> {
    const payload = await response.json();
    if (!response.ok) {
      throw new Error(payload?.message ?? `TrustPay request failed with ${response.status}`);
    }
    return schema.parse(payload);
  }
}

function baseUrlForEnvironment(environment: TrustPayEnvironment): string {
  switch (environment) {
    case "local":
    case "testnet":
      return "http://localhost:8787";
  }
}

const checkoutConfigSchema = {
  parse(value: unknown): CheckoutConfig {
    return value as CheckoutConfig;
  },
};

const blacklistActionSchema = {
  parse(value: unknown): { address: string; action: string } {
    return value as { address: string; action: string };
  },
};

const blacklistAddressesSchema = {
  parse(value: unknown): { addresses: string[] } {
    return value as { addresses: string[] };
  },
};

const dashboardSummarySchema = {
  parse(value: unknown): DashboardSummary {
    const summary = value as DashboardSummary;
    return {
      ...summary,
      orders: orderSchema.array().parse(summary.orders),
      payments: paymentSchema.array().parse(summary.payments),
      escrows: escrowSchema.array().parse(summary.escrows),
      disputes: disputeSchema.array().parse(summary.disputes),
      webhooks: webhookEventSchema.array().parse(summary.webhooks),
    };
  },
};

export { TrustPay as SuiTrustPay };
