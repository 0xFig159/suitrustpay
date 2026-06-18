import { Transaction } from "@mysten/sui/transactions";
import {
  createId,
  type DexProvider,
  type DexRoute,
  type ExecutionPlanStep,
  type Order,
  type PaymentIntent,
  type Quote,
  type QuoteRequest,
  type TokenSymbol,
} from "@suitrustpay/shared";

const tokenRates: Record<TokenSymbol, number> = {
  USDC: 1,
  SUI: 4.2,
  WAL: 0.48,
  CETUS: 0.12,
  DEEP: 0.08,
  NS: 0.7,
};

const tokenPools: Record<Exclude<TokenSymbol, "USDC">, { protocol: string; poolId: string; feeBps: number }> = {
  SUI: { protocol: "Cetus Concentrated Liquidity", poolId: "cetus-sui-usdc-testnet", feeBps: 5 },
  WAL: { protocol: "DeepBook v3", poolId: "deepbook-wal-usdc-testnet", feeBps: 8 },
  CETUS: { protocol: "Cetus Concentrated Liquidity", poolId: "cetus-cetus-usdc-testnet", feeBps: 15 },
  DEEP: { protocol: "DeepBook v3", poolId: "deepbook-deep-usdc-testnet", feeBps: 10 },
  NS: { protocol: "Cetus Concentrated Liquidity", poolId: "cetus-ns-usdc-testnet", feeBps: 12 },
};

const basePriceImpactBps: Record<TokenSymbol, number> = {
  USDC: 0,
  SUI: 9,
  WAL: 18,
  CETUS: 28,
  DEEP: 24,
  NS: 22,
};

export interface DexQuoteProvider {
  readonly provider: DexProvider;
  quote(order: Order, request: QuoteRequest): Quote;
}

export interface AsyncDexQuoteProvider {
  readonly provider: DexProvider;
  quote(order: Order, request: QuoteRequest): Promise<Quote>;
}

export interface ChainEnvironment {
  network: "testnet" | "mainnet";
  protocolPackageId: string;
  protocolConfigObjectId: string;
  blacklistObjectId: string;
  merchantWallet: string;
  paymentRegistryPackageId?: string;
  disputeCourtPackageId?: string;
  settlementCoinType: string;
  settlementCoinObjectId?: string;
  payerAddress: string;
}

export const defaultChainEnvironment: ChainEnvironment = {
  network: "testnet",
  protocolPackageId: "0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547",
  protocolConfigObjectId: "0xc157aa52e56e8cb4c6bf685d0efe20266f3a1c424d241cbb5961d504540cfb9a",
  blacklistObjectId: "0x0000000000000000000000000000000000000000000000000000000000000000",
  merchantWallet: "0x366c943c11a541396fe586f8179a6fd1c237064b9bfd44cb7efd7255dad91314",
  disputeCourtPackageId: "0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547",
  settlementCoinType: "0x2::sui::SUI",
  payerAddress: "0x366c943c11a541396fe586f8179a6fd1c237064b9bfd44cb7efd7255dad91314",
};

export function chainEnvironmentFromEnv(env: Record<string, string | undefined>): ChainEnvironment {
  return {
    network: env.SUI_NETWORK === "mainnet" ? "mainnet" : defaultChainEnvironment.network,
    protocolPackageId: env.SUI_PROTOCOL_PACKAGE_ID ?? defaultChainEnvironment.protocolPackageId,
    protocolConfigObjectId: env.SUI_PROTOCOL_CONFIG_OBJECT_ID ?? defaultChainEnvironment.protocolConfigObjectId,
    blacklistObjectId: env.SUI_BLACKLIST_OBJECT_ID ?? defaultChainEnvironment.blacklistObjectId,
    merchantWallet: env.SUI_MERCHANT_WALLET ?? defaultChainEnvironment.merchantWallet,
    paymentRegistryPackageId: env.SUI_PAYMENT_REGISTRY_PACKAGE_ID ?? defaultChainEnvironment.paymentRegistryPackageId,
    disputeCourtPackageId: env.SUI_DISPUTE_COURT_PACKAGE_ID ?? defaultChainEnvironment.disputeCourtPackageId,
    settlementCoinType: env.SUI_SETTLEMENT_COIN_TYPE ?? defaultChainEnvironment.settlementCoinType,
    settlementCoinObjectId: env.SUI_SETTLEMENT_COIN_OBJECT_ID ?? defaultChainEnvironment.settlementCoinObjectId,
    payerAddress: env.SUI_PAYER_ADDRESS ?? defaultChainEnvironment.payerAddress,
  };
}

export class MockDexQuoteProvider implements DexQuoteProvider {
  readonly provider: DexProvider = {
    id: "mock-sui-dex-router",
    name: "Mock Sui DEX Router",
    kind: "mock",
  };

  quote(order: Order, request: QuoteRequest): Quote {
    return createQuoteWithProvider(order, request, this);
  }
}

export const mockDexQuoteProvider = new MockDexQuoteProvider();

export function createQuote(order: Order, request: QuoteRequest, provider: DexQuoteProvider = mockDexQuoteProvider): Quote {
  return provider.quote(order, request);
}

export async function createQuoteAsync(
  order: Order,
  request: QuoteRequest,
  env: Record<string, string | undefined> = process.env,
): Promise<Quote> {
  if (env.DEX_PROVIDER === "aftermath") {
    return new AftermathDexQuoteProvider(env).quote(order, request);
  }
  return createQuote(order, request);
}

export class AftermathDexQuoteProvider implements AsyncDexQuoteProvider {
  readonly provider: DexProvider = {
    id: "aftermath-router",
    name: "Aftermath Smart Order Router",
    kind: "aggregator",
  };

  private readonly env: Record<string, string | undefined>;

  constructor(env: Record<string, string | undefined> = process.env) {
    this.env = env;
  }

  async quote(order: Order, request: QuoteRequest): Promise<Quote> {
    const Aftermath = await importAftermathSdk();
    const network = this.env.SUI_NETWORK === "mainnet" ? "MAINNET" : "TESTNET";
    const afSdk = new Aftermath(network);
    await afSdk.init();
    const router = afSdk.Router();
    const targetAtomic = usdcToAtomicUnits(order.amount);
    const route = await router.getCompleteTradeRouteGivenAmountOut({
      coinInType: coinTypeForToken(request.inputToken, this.env),
      coinOutType: coinTypeForToken("USDC", this.env),
      coinOutAmount: BigInt(targetAtomic),
      slippage: request.slippageBps / 10_000,
    });
    const inputAmount = Number(route.coinIn.amount) / tokenDecimalsFactor(request.inputToken);
    const outputAmount = Number(route.coinOut.amount) / tokenDecimalsFactor("USDC");
    const priceImpactBps = Math.max(0, Math.round(Number(route.spotPrice ?? 0) * 100));
    const routePlan = buildDexRoute(this.provider, request.inputToken, inputAmount, outputAmount, priceImpactBps);
    const protocols = extractAftermathProtocols(route);
    return {
      id: createId("qt"),
      orderId: order.id,
      inputToken: request.inputToken,
      targetToken: "USDC",
      inputAmount: inputAmount.toFixed(6),
      targetAmount: outputAmount.toFixed(2),
      minimumOutput: (outputAmount * (1 - request.slippageBps / 10_000)).toFixed(2),
      slippageBps: request.slippageBps,
      route: [...protocols, "USDC", "Escrow Vault"],
      routePlan: { ...routePlan, provider: this.provider, path: request.inputToken === "USDC" ? ["USDC"] : [request.inputToken, "USDC"] },
      provider: this.provider,
      priceImpactBps,
      estimatedGasMist: routePlan.estimatedGasMist,
      executionPlan: routePlan.executionPlan,
      expiresAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
      gasSponsored: false,
    };
  }
}

function createQuoteWithProvider(order: Order, request: QuoteRequest, provider: DexQuoteProvider): Quote {
  const amount = Number(order.amount);
  const priceImpactBps = estimatePriceImpactBps(request.inputToken, amount);
  const executionRate = tokenRates[request.inputToken] * (1 - priceImpactBps / 10_000);
  const inputAmount = amount / executionRate;
  const minimumOutput = amount * (1 - request.slippageBps / 10_000);
  const routePlan = buildDexRoute(provider.provider, request.inputToken, inputAmount, amount, priceImpactBps);

  return {
    id: createId("qt"),
    orderId: order.id,
    inputToken: request.inputToken,
    targetToken: "USDC",
    inputAmount: inputAmount.toFixed(6),
    targetAmount: amount.toFixed(2),
    minimumOutput: minimumOutput.toFixed(2),
    slippageBps: request.slippageBps,
    route: [...routePlan.path, "Escrow Vault"],
    routePlan,
    provider: routePlan.provider,
    priceImpactBps: routePlan.priceImpactBps,
    estimatedGasMist: routePlan.estimatedGasMist,
    executionPlan: routePlan.executionPlan,
    expiresAt: new Date(Date.now() + 2 * 60 * 1000).toISOString(),
    gasSponsored: false,
  };
}

export function buildPaymentIntent(order: Order, quote: Quote, env = defaultChainEnvironment): PaymentIntent {
  const tx = buildEscrowTransaction(order, quote, env);
  return paymentIntentFromTransaction(order, quote, tx, env);
}

export async function buildPaymentIntentAsync(
  order: Order,
  quote: Quote,
  env = defaultChainEnvironment,
): Promise<PaymentIntent> {
  if (process.env.DEX_PROVIDER === "aftermath" && quote.inputToken !== "USDC") {
    const tx = await buildAftermathSwapEscrowTransaction(order, quote, env);
    return paymentIntentFromTransaction(order, quote, tx, env);
  }
  return buildPaymentIntent(order, quote, env);
}

function paymentIntentFromTransaction(order: Order, quote: Quote, tx: Transaction, env: ChainEnvironment): PaymentIntent {
  const moveCalls = [
    `${env.protocolPackageId}::trust_protocol::create_order`,
    `${env.protocolPackageId}::trust_protocol::lock_escrow<${env.settlementCoinType}>`,
  ];

  const steps = [
    `take ${quote.inputAmount} ${quote.inputToken}`,
    quote.inputToken === "USDC" ? "skip swap" : `swap through ${quote.provider.name} to USDC`,
    `call trust_protocol::create_order for ${quote.targetAmount} USDC`,
    `call trust_protocol::lock_escrow<${env.settlementCoinType}> with settlement coin`,
    `set protection deadline from ${order.protectionWindow}`,
    "register payment for duplicate protection",
    "create Escrow<Coin<USDC>> custody object",
    "index order for dispute and reputation layers",
    "wallet signs and executes on Sui testnet",
  ];

  return {
    id: createId("pi"),
    orderId: order.id,
    quoteId: quote.id,
    sponsored: false,
    ptbKind: "swap-escrow-receipt",
    steps,
    transactionBytes: tx.serialize(),
    transactionKind: "sui-transaction-json",
    moveCalls,
    provider: quote.provider,
    priceImpactBps: quote.priceImpactBps,
    estimatedGasMist: quote.estimatedGasMist,
    executionPlan: quote.executionPlan,
  };
}

export function isQuoteExpired(quote: Quote): boolean {
  return Date.parse(quote.expiresAt) <= Date.now();
}

export function buildEscrowTransaction(order: Order, quote: Quote, env = defaultChainEnvironment): Transaction {
  const tx = new Transaction();
  const amountAtomic = usdcToAtomicUnits(quote.targetAmount);

  tx.setSenderIfNotSet(env.payerAddress);

  const settlementSource =
    env.settlementCoinObjectId && env.settlementCoinObjectId !== "gas"
      ? tx.object(env.settlementCoinObjectId)
      : tx.gas;

  const [settlementCoin] = tx.splitCoins(settlementSource, [tx.pure.u64(amountAtomic)]);
  addEscrowCalls(tx, order, quote, settlementCoin, env);

  return tx;
}

async function buildAftermathSwapEscrowTransaction(order: Order, quote: Quote, env: ChainEnvironment): Promise<Transaction> {
  const Aftermath = await importAftermathSdk();
  const network = env.network === "mainnet" ? "MAINNET" : "TESTNET";
  const afSdk = new Aftermath(network);
  await afSdk.init();
  const router = afSdk.Router();
  const route = await router.getCompleteTradeRouteGivenAmountOut({
    coinInType: coinTypeForToken(quote.inputToken, process.env),
    coinOutType: env.settlementCoinType,
    coinOutAmount: BigInt(usdcToAtomicUnits(quote.targetAmount)),
    slippage: quote.slippageBps / 10_000,
  });
  const tx = new Transaction();
  tx.setSenderIfNotSet(env.payerAddress);
  const result = await router.addTransactionForCompleteTradeRoute({
    tx,
    completeRoute: route,
    slippage: quote.slippageBps / 10_000,
    walletAddress: env.payerAddress,
  });
  addEscrowCalls(result.tx ?? tx, order, quote, result.coinOutId, env);
  return result.tx ?? tx;
}

function addEscrowCalls(
  tx: Transaction,
  order: Order,
  quote: Quote,
  settlementCoin: any,
  env: ChainEnvironment,
): void {
  const amountAtomic = usdcToAtomicUnits(quote.targetAmount);

  const createdOrder = tx.moveCall({
    target: `${env.protocolPackageId}::trust_protocol::create_order`,
    arguments: [
      tx.object(env.protocolConfigObjectId),
      tx.pure.address(env.merchantWallet),
      tx.pure.u64(amountAtomic),
      tx.pure.vector("u8", metadataHashBytes(order)),
      tx.pure.vector("u8", externalIdBytes(order)),
      tx.pure.u64(protectionWindowMs(order.protectionWindow)),
      tx.object.clock(),
    ],
  });

  const escrow = tx.moveCall({
    target: `${env.protocolPackageId}::trust_protocol::lock_escrow`,
    typeArguments: [env.settlementCoinType],
    arguments: [tx.object(env.blacklistObjectId), createdOrder, settlementCoin, tx.pure.address(env.payerAddress)],
  });

  tx.transferObjects([createdOrder, escrow], tx.pure.address(env.payerAddress));
}

export function decodeTransactionJson(transactionBytes: string): unknown {
  return JSON.parse(transactionBytes);
}

function usdcToAtomicUnits(amount: string): string {
  const [wholePart, rawFraction = ""] = amount.split(".");
  const fraction = rawFraction.padEnd(6, "0").slice(0, 6);
  return (BigInt(wholePart) * 1_000_000n + BigInt(fraction)).toString();
}

function protectionWindowMs(window: Order["protectionWindow"]): string {
  switch (window) {
    case "15m":
      return String(15 * 60 * 1000);
    case "1h":
      return String(60 * 60 * 1000);
    case "24h":
      return String(24 * 60 * 60 * 1000);
    case "72h":
      return String(72 * 60 * 60 * 1000);
  }
}

function metadataHashBytes(order: Order): number[] {
  const data = `${order.id}:${order.amount}:${order.merchantId}`;
  return Array.from(new TextEncoder().encode(data));
}

function externalIdBytes(order: Order): number[] {
  return Array.from(new TextEncoder().encode(order.id));
}

function estimatePriceImpactBps(inputToken: TokenSymbol, usdcAmount: number): number {
  if (inputToken === "USDC") {
    return 0;
  }
  const sizeBps = Math.min(35, Math.floor(usdcAmount / 25));
  return basePriceImpactBps[inputToken] + sizeBps;
}

function buildDexRoute(
  provider: DexProvider,
  inputToken: TokenSymbol,
  inputAmount: number,
  targetAmount: number,
  priceImpactBps: number,
): DexRoute {
  const path: TokenSymbol[] = inputToken === "USDC" ? ["USDC"] : [inputToken, "USDC"];
  const legs =
    inputToken === "USDC"
      ? []
      : [
          {
            protocol: tokenPools[inputToken].protocol,
            poolId: tokenPools[inputToken].poolId,
            fromToken: inputToken,
            toToken: "USDC" as const,
            expectedInput: inputAmount.toFixed(6),
            expectedOutput: targetAmount.toFixed(2),
            feeBps: tokenPools[inputToken].feeBps,
          },
        ];

  return {
    id: createId("route"),
    provider,
    legs,
    path,
    priceImpactBps,
    estimatedGasMist: estimateGasMist(inputToken, legs.length),
    executionPlan: buildExecutionPlan(inputToken, provider, legs.length),
  };
}

function estimateGasMist(inputToken: TokenSymbol, legCount: number): string {
  const baseMist = 18_000_000n;
  const swapMist = BigInt(legCount) * 12_000_000n;
  const tokenOverheadMist = inputToken === "USDC" ? 0n : 3_000_000n;
  return (baseMist + swapMist + tokenOverheadMist).toString();
}

function buildExecutionPlan(inputToken: TokenSymbol, provider: DexProvider, legCount: number): ExecutionPlanStep[] {
  const plan: ExecutionPlanStep[] = [
    { kind: "take-input", label: `Collect payer ${inputToken} coin` },
  ];

  if (legCount > 0) {
    plan.push({
      kind: "swap",
      label: `Route ${inputToken} to USDC via ${provider.name}`,
      module: "dex_router::swap_exact_input",
    });
  }

  plan.push(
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
  );

  return plan;
}

async function importAftermathSdk(): Promise<any> {
  try {
    const mod = await (new Function("specifier", "return import(specifier)") as (specifier: string) => Promise<any>)(
      "aftermath-ts-sdk",
    );
    return mod.Aftermath ?? mod.default;
  } catch (error) {
    throw new Error(
      `DEX_PROVIDER=aftermath requires the Aftermath TypeScript SDK to be installed and available at runtime: ${
        error instanceof Error ? error.message : String(error)
      }`,
    );
  }
}

function coinTypeForToken(token: TokenSymbol, env: Record<string, string | undefined>): string {
  const key = `SUI_COIN_TYPE_${token}`;
  const configured = env[key];
  if (configured) {
    return configured;
  }
  if (token === "SUI") {
    return "0x2::sui::SUI";
  }
  if (token === "USDC") {
    return env.SUI_SETTLEMENT_COIN_TYPE ?? "0x2::sui::SUI";
  }
  throw new Error(`Missing ${key} for live DEX quote of ${token}`);
}

function tokenDecimalsFactor(token: TokenSymbol): number {
  return token === "SUI" ? 1_000_000_000 : 1_000_000;
}

function extractAftermathProtocols(route: unknown): string[] {
  const rawRoutes = (route as { routes?: Array<{ paths?: Array<{ protocolName?: string; protocol?: string }> }> }).routes ?? [];
  const protocols = rawRoutes.flatMap((rawRoute) =>
    (rawRoute.paths ?? []).map((path) => path.protocolName ?? path.protocol ?? "DEX pool"),
  );
  return protocols.length > 0 ? [...new Set(protocols)] : ["Aftermath Router"];
}
