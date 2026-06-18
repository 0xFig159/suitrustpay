import { z } from "zod";

export const orderStatusSchema = z.enum([
  "pending",
  "escrowed",
  "released",
  "disputed",
  "evidence",
  "voting",
  "refunded",
  "failed",
  "expired",
]);

export const tokenSymbolSchema = z.enum(["SUI", "USDC", "WAL", "CETUS", "DEEP", "NS"]);

export const protectionWindowSchema = z.enum(["15m", "1h", "24h", "72h"]);

export const disputeStatusSchema = z.enum(["proposed", "evidence", "voting", "resolved"]);

export const jurorRoleSchema = z.enum(["buyer", "merchant", "neutral"]);

export const merchantSchema = z.object({
  id: z.string(),
  name: z.string(),
  walletAddress: z.string(),
  webhookUrl: z.string().url().optional(),
  apiKeyPreview: z.string(),
});

export const createOrderSchema = z.object({
  amount: z.coerce.number().positive(),
  currency: z.literal("USDC").default("USDC"),
  protectionWindow: protectionWindowSchema.default("24h"),
  merchantId: z.string().optional(),
  metadata: z.record(z.string(), z.string()).default({}),
});

export const orderSchema = z.object({
  id: z.string(),
  merchantId: z.string(),
  amount: z.string(),
  settlementCurrency: z.literal("USDC"),
  status: orderStatusSchema,
  checkoutUrl: z.string().url(),
  protectionWindow: protectionWindowSchema,
  protectionDeadline: z.string(),
  escrowId: z.string().optional(),
  expiresAt: z.string(),
  createdAt: z.string(),
  txDigest: z.string().optional(),
  quoteId: z.string().optional(),
  metadata: z.record(z.string(), z.string()).default({}),
});

export const quoteRequestSchema = z.object({
  orderId: z.string(),
  inputToken: tokenSymbolSchema,
  slippageBps: z.number().int().min(1).max(1000).default(50),
  payer: z.string().optional(),
});

export const dexProviderSchema = z.object({
  id: z.string(),
  name: z.string(),
  kind: z.enum(["mock", "aggregator", "direct-pool"]),
});

export const routeLegSchema = z.object({
  protocol: z.string(),
  poolId: z.string(),
  fromToken: tokenSymbolSchema,
  toToken: tokenSymbolSchema,
  expectedInput: z.string(),
  expectedOutput: z.string(),
  feeBps: z.number().int().nonnegative(),
});

export const executionPlanStepSchema = z.object({
  kind: z.enum(["take-input", "swap", "escrow", "receipt", "index"]),
  label: z.string(),
  module: z.string().optional(),
});

export const dexRouteSchema = z.object({
  id: z.string(),
  provider: dexProviderSchema,
  legs: z.array(routeLegSchema),
  path: z.array(tokenSymbolSchema),
  priceImpactBps: z.number().int().nonnegative(),
  estimatedGasMist: z.string(),
  executionPlan: z.array(executionPlanStepSchema),
});

export const quoteSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  inputToken: tokenSymbolSchema,
  targetToken: z.literal("USDC"),
  inputAmount: z.string(),
  targetAmount: z.string(),
  minimumOutput: z.string(),
  slippageBps: z.number(),
  route: z.array(z.string()),
  routePlan: dexRouteSchema,
  provider: dexProviderSchema,
  priceImpactBps: z.number().int().nonnegative(),
  estimatedGasMist: z.string(),
  executionPlan: z.array(executionPlanStepSchema),
  expiresAt: z.string(),
  gasSponsored: z.boolean(),
});

export const paymentIntentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  quoteId: z.string(),
  sponsored: z.boolean(),
  ptbKind: z.literal("swap-escrow-receipt"),
  steps: z.array(z.string()),
  transactionBytes: z.string(),
  transactionKind: z.literal("sui-transaction-json").default("sui-transaction-json"),
  moveCalls: z.array(z.string()).default([]),
  provider: dexProviderSchema,
  priceImpactBps: z.number().int().nonnegative(),
  estimatedGasMist: z.string(),
  executionPlan: z.array(executionPlanStepSchema),
});

export const confirmPaymentSchema = z.object({
  orderId: z.string(),
  quoteId: z.string(),
  payer: z.string(),
  txDigest: z.string().optional(),
});

export const paymentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  inputToken: tokenSymbolSchema,
  inputAmount: z.string(),
  settledAmount: z.string(),
  txDigest: z.string(),
  payer: z.string(),
  createdAt: z.string(),
});

export const escrowSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  amountUsdc: z.string(),
  buyer: z.string(),
  merchant: z.string(),
  status: z.enum(["locked", "released", "refunded", "disputed"]),
  releaseTime: z.string(),
});

export const evidenceSchema = z.object({
  id: z.string(),
  disputeId: z.string(),
  submitter: z.string(),
  walrusBlobId: z.string(),
  contentHash: z.string(),
  storageCost: z.string(),
  accepted: z.boolean(),
  createdAt: z.string(),
});

export const disputeSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  escrowId: z.string(),
  status: disputeStatusSchema,
  reason: z.string(),
  refundVotes: z.number(),
  merchantVotes: z.number(),
  jury: z.array(
    z.object({
      address: z.string(),
      role: jurorRoleSchema,
      reputationScore: z.number(),
    }),
  ),
  evidence: z.array(evidenceSchema),
  createdAt: z.string(),
});

export const createDisputeSchema = z.object({
  orderId: z.string(),
  reason: z.string().min(8),
  buyer: z.string(),
});

export const submitEvidenceSchema = z.object({
  disputeId: z.string(),
  submitter: z.string(),
  walrusBlobId: z.string(),
  contentHash: z.string(),
  storageCost: z.string(),
});

export const walrusUploadSchema = z.object({
  disputeId: z.string().optional(),
  submitter: z.string(),
  fileName: z.string().default("evidence.json"),
  contentType: z.string().default("application/json"),
  content: z.string().min(1),
  epochs: z.number().int().min(1).max(53).default(2),
});

export const walrusUploadResultSchema = z.object({
  blobId: z.string(),
  blobObjectId: z.string().optional(),
  endEpoch: z.number().optional(),
  cost: z.string(),
  contentHash: z.string(),
  size: z.number(),
  publisherUrl: z.string().url(),
  aggregatorUrl: z.string().url(),
  readUrl: z.string().url(),
  raw: z.unknown(),
});

export const startVotingSchema = z.object({
  disputeId: z.string(),
});

export const castVoteSchema = z.object({
  disputeId: z.string(),
  juror: z.string(),
  vote: z.enum(["refund", "merchant"]),
});

export const resolveDisputeSchema = z.object({
  disputeId: z.string(),
});

export const addToBlacklistSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{1,64}$/, "Invalid Sui address format"),
});

export const removeFromBlacklistSchema = z.object({
  address: z.string().regex(/^0x[a-fA-F0-9]{1,64}$/, "Invalid Sui address format"),
});

export const reputationProfileSchema = z.object({
  owner: z.string(),
  role: z.enum(["merchant", "buyer", "juror"]),
  stake: z.string(),
  totalOrders: z.number(),
  refundRate: z.number(),
  majorityRate: z.number().optional(),
  reputationScore: z.number(),
});

export const webhookEventSchema = z.object({
  id: z.string(),
  type: z.enum(["order.escrowed", "order.disputed", "order.refunded", "order.released"]),
  orderId: z.string(),
  amount: z.string(),
  currency: z.literal("USDC"),
  signature: z.string(),
  delivered: z.boolean(),
  createdAt: z.string(),
});

export type OrderStatus = z.infer<typeof orderStatusSchema>;
export type TokenSymbol = z.infer<typeof tokenSymbolSchema>;
export type Merchant = z.infer<typeof merchantSchema>;
export type CreateOrderInput = z.infer<typeof createOrderSchema>;
export type Order = z.infer<typeof orderSchema>;
export type QuoteRequest = z.infer<typeof quoteRequestSchema>;
export type DexProvider = z.infer<typeof dexProviderSchema>;
export type RouteLeg = z.infer<typeof routeLegSchema>;
export type ExecutionPlanStep = z.infer<typeof executionPlanStepSchema>;
export type DexRoute = z.infer<typeof dexRouteSchema>;
export type Quote = z.infer<typeof quoteSchema>;
export type PaymentIntent = z.infer<typeof paymentIntentSchema>;
export type ConfirmPaymentInput = z.infer<typeof confirmPaymentSchema>;
export type Payment = z.infer<typeof paymentSchema>;
export type Escrow = z.infer<typeof escrowSchema>;
export type Evidence = z.infer<typeof evidenceSchema>;
export type Dispute = z.infer<typeof disputeSchema>;
export type CreateDisputeInput = z.infer<typeof createDisputeSchema>;
export type SubmitEvidenceInput = z.infer<typeof submitEvidenceSchema>;
export type WalrusUploadInput = z.infer<typeof walrusUploadSchema>;
export type WalrusUploadResult = z.infer<typeof walrusUploadResultSchema>;
export type StartVotingInput = z.infer<typeof startVotingSchema>;
export type CastVoteInput = z.infer<typeof castVoteSchema>;
export type ResolveDisputeInput = z.infer<typeof resolveDisputeSchema>;
export type ReputationProfile = z.infer<typeof reputationProfileSchema>;
export type WebhookEvent = z.infer<typeof webhookEventSchema>;
export type AddToBlacklistInput = z.infer<typeof addToBlacklistSchema>;
export type RemoveFromBlacklistInput = z.infer<typeof removeFromBlacklistSchema>;

export const supportedTokens: TokenSymbol[] = ["SUI", "USDC", "WAL", "CETUS", "DEEP", "NS"];

export function createId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replaceAll("-", "").slice(0, 18)}`;
}
