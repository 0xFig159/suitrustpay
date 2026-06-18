import { ConnectButton, useCurrentAccount, useSignAndExecuteTransaction } from "@mysten/dapp-kit";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Button, Panel } from "@suitrustpay/ui";
import { useState } from "react";
import type { PaymentIntent, Quote, TokenSymbol } from "@suitrustpay/shared";
import {
  confirmPayment,
  createDispute,
  createDemoOrder,
  createPaymentIntent,
  createQuote,
  getCheckoutConfig,
  getOrder,
} from "./api";
import { useCheckoutStore } from "./store";

function orderIdFromPath(): string {
  const [, maybeCheckout, id] = window.location.pathname.split("/");
  if (maybeCheckout === "checkout" && id) {
    return id;
  }
  return "ord_demo";
}

function isCheckoutRoute(): boolean {
  return window.location.pathname.split("/")[1] === "checkout";
}

export function App() {
  const orderId = orderIdFromPath();
  const isCheckout = isCheckoutRoute();
  const account = useCurrentAccount();
  const selectedToken = useCheckoutStore((state) => state.selectedToken);
  const slippageBps = useCheckoutStore((state) => state.slippageBps);
  const setSelectedToken = useCheckoutStore((state) => state.setSelectedToken);
  const setSlippageBps = useCheckoutStore((state) => state.setSlippageBps);
  const signAndExecute = useSignAndExecuteTransaction();
  const [refundReason, setRefundReason] = useState("Service was not delivered as promised");

  const configQuery = useQuery({ queryKey: ["checkout-config"], queryFn: getCheckoutConfig });
  const orderQuery = useQuery({
    queryKey: ["order", orderId],
    queryFn: () => getOrder(orderId),
    retry: false,
    enabled: isCheckout,
  });
  const homeOrderMutation = useMutation({
    mutationFn: createDemoOrder,
    onSuccess: (order) => {
      window.location.href = new URL(order.checkoutUrl).pathname;
    },
  });
  const quoteQuery = useQuery({
    queryKey: ["quote", orderId, selectedToken, slippageBps],
    queryFn: () => createQuote({ orderId, inputToken: selectedToken, slippageBps }),
    enabled: orderQuery.isSuccess,
  });
  const intentMutation = useMutation({
    mutationFn: () => createPaymentIntent({ orderId, inputToken: selectedToken, slippageBps, payer: account?.address }),
  });
  const confirmMutation = useMutation({
    mutationFn: async () => {
      if (!account?.address) {
        throw new Error("Connect a Sui testnet wallet before locking escrow.");
      }
      const intent = await intentMutation.mutateAsync();
      const result = await signAndExecute.mutateAsync({
        transaction: intent.transactionBytes,
        chain: "sui:testnet",
      });
      return confirmPayment({
        orderId,
        quoteId: intent.quoteId,
        payer: account.address,
        txDigest: result.digest,
      });
    },
  });
  const disputeMutation = useMutation({
    mutationFn: () => {
      if (!account?.address) {
        throw new Error("Connect a Sui testnet wallet before opening a refund proposal.");
      }
      return createDispute({
        orderId,
        buyer: account.address,
        reason: refundReason,
      });
    },
  });

  const order = orderQuery.data;
  const quote = quoteQuery.data;
  const isEscrowed = confirmMutation.data || order?.status === "escrowed";
  const supportedTokens = configQuery.data?.supportedTokens ?? ["USDC", "SUI", "WAL", "CETUS", "DEEP", "NS"];
  const paymentTokens = [...supportedTokens].sort((a, b) => {
    if (a === "USDC") return -1;
    if (b === "USDC") return 1;
    return 0;
  });
  const routePath = getRoutePath(quote);
  const routeLegs = getRouteLegs(quote);
  const providerName = getProviderName(quote);
  const priceImpactBps = getPriceImpactBps(quote);
  const estimatedGasMist = quote?.estimatedGasMist ?? quote?.routePlan?.estimatedGasMist;
  const settlementSteps = getSettlementSteps(order?.protectionWindow, quote, intentMutation.data);

  if (!isCheckout) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-950">
        <div className="mx-auto grid min-h-screen max-w-6xl gap-8 px-5 py-8 lg:grid-cols-[1fr_420px] lg:items-center">
          <section>
            <p className="text-sm font-semibold uppercase tracking-normal text-sky-700">SuiTrustPay</p>
            <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight md:text-6xl">
              Multi-asset checkout. USDC escrow settlement.
            </h1>
            <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
              Accept Sui ecosystem assets, route through DEX liquidity into USDC, lock settlement in escrow, and keep disputes evidence-backed.
            </p>
            <div className="mt-8 grid gap-3 text-sm text-slate-600 sm:grid-cols-3">
              <div className="rounded-lg border border-slate-200 bg-white p-4">DEX-routed multi-asset pay-in</div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">USDC escrow settlement</div>
              <div className="rounded-lg border border-slate-200 bg-white p-4">Evidence-backed dispute flow</div>
            </div>
          </section>

          <Panel className="space-y-4">
            <div>
              <p className="text-sm text-slate-500">Demo paths</p>
              <h2 className="mt-2 text-2xl font-semibold">Start recording here</h2>
            </div>
            <Button
              className="w-full"
              disabled={homeOrderMutation.isPending}
              onClick={() => homeOrderMutation.mutate()}
            >
              {homeOrderMutation.isPending ? "Creating demo order..." : "Create demo checkout"}
            </Button>
            <a
              className="flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-950 hover:bg-slate-50"
              href="http://localhost:5174"
            >
              Open merchant dashboard
            </a>
            <a
              className="flex h-10 items-center justify-center rounded-md px-4 text-sm font-medium text-slate-700 hover:bg-slate-100"
              href="https://suipaykit.com"
            >
              Project website placeholder
            </a>
            {homeOrderMutation.error ? (
              <div className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                {homeOrderMutation.error.message}
              </div>
            ) : null}
            <div className="rounded-lg bg-slate-950 p-4 text-sm text-white">
              <p className="font-medium">Recording flow</p>
              <p className="mt-2 text-slate-300">
                {"Create checkout -> pick asset -> inspect DEX route -> sign swap+escrow PTB -> open dispute -> manage settlement in Dashboard."}
              </p>
            </div>
          </Panel>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto grid min-h-screen max-w-6xl gap-8 px-5 py-8 lg:grid-cols-[1fr_420px] lg:items-center">
        <section>
          <p className="text-sm font-semibold uppercase tracking-normal text-sky-700">SuiTrustPay Protected Checkout</p>
          <h1 className="mt-4 max-w-3xl text-4xl font-semibold leading-tight md:text-6xl">
            Pay with any supported asset. Settle merchant escrow in USDC.
          </h1>
          <p className="mt-5 max-w-2xl text-lg leading-8 text-slate-600">
            The checkout quotes a DEX route, enforces slippage and minimum output, then locks USDC in escrow with a dispute window before release.
          </p>
          <div className="mt-8 grid gap-3 text-sm text-slate-600 sm:grid-cols-3">
            <div className="rounded-lg border border-slate-200 bg-white p-4">Provider-selected DEX route</div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">USDC escrow settlement</div>
            <div className="rounded-lg border border-slate-200 bg-white p-4">Dispute-ready evidence trail</div>
          </div>
        </section>

        <Panel className="p-0">
          <div className="border-b border-slate-200 p-5">
            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm text-slate-500">Order</p>
                <p className="font-mono text-sm font-medium">{order?.id ?? orderId}</p>
              </div>
              <ConnectButton />
            </div>
          </div>

          <div className="space-y-5 p-5">
            {orderQuery.isError ? (
              <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                <p>Order not found. The API uses in-memory demo data, so old checkout links expire after restart.</p>
                <a className="mt-3 inline-flex font-medium text-red-800 underline" href="/">
                  Create a fresh demo checkout
                </a>
              </div>
            ) : null}

            <div className="rounded-lg bg-slate-950 p-5 text-white">
              <p className="text-sm text-slate-300">Total due</p>
              <p className="mt-2 text-4xl font-semibold">{order?.amount ?? "0.00"} USDC</p>
              <p className="mt-3 text-sm text-slate-300">
                Funds lock in escrow until {order?.protectionWindow ?? "24h"} protection expires.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center text-xs">
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <p className="font-medium">1. Pay</p>
                <p className="mt-1 text-slate-500">Choose asset</p>
              </div>
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <p className="font-medium">2. Route</p>
                <p className="mt-1 text-slate-500">Swap to USDC</p>
              </div>
              <div className="rounded-md border border-slate-200 bg-white p-3">
                <p className="font-medium">3. Escrow</p>
                <p className="mt-1 text-slate-500">Settle or dispute</p>
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-3">
                <label className="text-sm font-medium text-slate-700">Pay with</label>
                <span className="text-xs font-medium text-sky-700">Routes settle as USDC</span>
              </div>
              <div className="mt-2 grid grid-cols-3 gap-2">
                {paymentTokens.map((token) => (
                  <button
                    key={token}
                    className={`rounded-md border px-3 py-2 text-sm font-medium ${
                      selectedToken === token
                        ? "border-sky-500 bg-sky-50 text-sky-800"
                        : "border-slate-200 bg-white text-slate-700"
                    }`}
                    onClick={() => setSelectedToken(token as TokenSymbol)}
                    type="button"
                  >
                    {token}
                  </button>
                ))}
              </div>
              <p className="mt-2 text-xs text-slate-500">
                Buyers can pay with supported Sui assets; the merchant receives a USDC escrow position, not volatile token custody.
              </p>
            </div>

            <div className="rounded-lg border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-3">
                <span className="text-sm text-slate-500">DEX quote</span>
                <span className="rounded-full bg-emerald-100 px-2 py-1 text-xs font-medium text-emerald-700">
                  {providerName}
                </span>
              </div>
              <p className="mt-3 text-xl font-semibold">
                {quote ? `${quote.inputAmount} ${quote.inputToken}` : "Getting route..."}
              </p>
              <p className="mt-2 text-sm text-slate-600">{routePath.join(" -> ")}</p>
              <div className="mt-4 grid grid-cols-2 gap-2 text-xs text-slate-600">
                <Metric label="Target settlement" value={`${quote?.targetAmount ?? order?.amount ?? "--"} USDC`} />
                <Metric label="Minimum output" value={`${quote?.minimumOutput ?? "--"} USDC`} />
                <Metric label="Slippage tolerance" value={formatBps(slippageBps)} />
                <Metric label="Price impact" value={formatBps(priceImpactBps)} tone={priceImpactBps > 100 ? "warn" : "default"} />
              </div>
              <label className="mt-4 block text-xs font-medium text-slate-600" htmlFor="slippage">
                Slippage guard
              </label>
              <select
                className="mt-1 w-full rounded-md border border-slate-200 bg-white px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-sky-400"
                id="slippage"
                onChange={(event) => setSlippageBps(Number(event.target.value))}
                value={slippageBps}
              >
                <option value={25}>0.25% — tight</option>
                <option value={50}>0.50% — standard</option>
                <option value={100}>1.00% — volatile route</option>
              </select>
              {routeLegs.length > 0 ? (
                <div className="mt-4 space-y-2">
                  {routeLegs.map((leg, index) => (
                    <div key={`${leg.poolId}-${index}`} className="rounded-md border border-slate-200 bg-white p-3 text-xs text-slate-600">
                      <div className="flex items-center justify-between gap-3">
                        <span className="font-medium text-slate-800">{leg.protocol}</span>
                        <span>{leg.feeBps} bps fee</span>
                      </div>
                      <p className="mt-1">
                        {leg.expectedInput} {leg.fromToken} → {leg.expectedOutput} {leg.toToken}
                      </p>
                      <p className="mt-1 font-mono text-[11px] text-slate-400">{leg.poolId}</p>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <p className="text-sm font-medium">USDC escrow settlement</p>
              <ul className="mt-3 space-y-2 text-sm text-slate-600">
                <li>Merchant settlement asset is fixed to USDC even when the buyer pays with SUI, WAL, CETUS, DEEP, or NS.</li>
                <li>The wallet signs the swap, escrow lock, receipt, and indexing steps in one PTB; there is no gasless sponsorship path.</li>
                <li>Disputes keep escrowed USDC locked until merchant release, buyer refund, or review resolution.</li>
              </ul>
            </div>

            <div className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex items-center justify-between gap-3">
                <p className="text-sm font-medium">PTB steps</p>
                <span className="text-xs text-slate-500">{estimatedGasMist ? `${estimatedGasMist} MIST est.` : "Wallet pays Sui gas"}</span>
              </div>
              <ol className="mt-3 space-y-2 text-sm text-slate-600">
                {settlementSteps.map((step) => (
                  <li key={step} className="flex gap-2">
                    <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-sky-500" />
                    <span>{step}</span>
                  </li>
                ))}
              </ol>
              {intentMutation.data?.moveCalls.length ? (
                <div className="mt-4 rounded-md bg-slate-50 p-3">
                  <p className="text-xs font-medium text-slate-500">Move calls</p>
                  <ol className="mt-2 space-y-1 text-xs text-slate-600">
                    {intentMutation.data.moveCalls.map((call) => (
                      <li key={call} className="font-mono">{call}</li>
                    ))}
                  </ol>
                </div>
              ) : null}
            </div>

            {intentMutation.data ? (
              <div className="rounded-lg border border-slate-200 bg-white p-4">
                <p className="text-sm font-medium">Signed intent preview</p>
                <ol className="mt-3 space-y-2 text-sm text-slate-600">
                  {intentMutation.data.steps.map((step) => (
                    <li key={step}>{step}</li>
                  ))}
                </ol>
              </div>
            ) : null}

            <Button
              className="w-full"
              disabled={!order || !account || confirmMutation.isPending || signAndExecute.isPending || Boolean(isEscrowed)}
              onClick={() => confirmMutation.mutate()}
            >
              {isEscrowed
                ? "Funds escrowed"
                : confirmMutation.isPending || signAndExecute.isPending
                  ? "Signing escrow transaction..."
                  : account
                    ? "Pay and lock escrow"
                    : "Connect wallet to pay"}
            </Button>

            {confirmMutation.data ? (
              <div className="rounded-md border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
                Escrow created on Sui: {confirmMutation.data.txDigest}
              </div>
            ) : null}

            {confirmMutation.error ? (
              <div className="rounded-md border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                {confirmMutation.error.message}
              </div>
            ) : null}

            {isEscrowed ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-4">
                <p className="text-sm font-medium text-amber-900">Refund protection</p>
                <p className="mt-1 text-sm text-amber-800">
                  Open a refund proposal during the protection window. Evidence can be attached from the merchant console.
                </p>
                <textarea
                  className="mt-3 min-h-20 w-full rounded-md border border-amber-200 bg-white p-3 text-sm text-slate-800 outline-none focus:ring-2 focus:ring-amber-400"
                  onChange={(event) => setRefundReason(event.target.value)}
                  value={refundReason}
                />
                <Button
                  className="mt-3 w-full"
                  disabled={disputeMutation.isPending || refundReason.length < 8}
                  onClick={() => disputeMutation.mutate()}
                  variant="secondary"
                >
                  {disputeMutation.isPending ? "Opening proposal..." : "Open refund proposal"}
                </Button>
                {disputeMutation.data ? (
                  <div className="mt-3 rounded-md border border-emerald-200 bg-white p-3 text-sm text-emerald-800">
                    Proposal opened: {disputeMutation.data.id}
                  </div>
                ) : null}
                {disputeMutation.error ? (
                  <div className="mt-3 rounded-md border border-red-200 bg-white p-3 text-sm text-red-700">
                    {disputeMutation.error.message}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        </Panel>
      </div>
    </main>
  );
}

function Metric({
  label,
  value,
  tone = "default",
}: {
  label: string;
  value: string;
  tone?: "default" | "warn";
}) {
  return (
    <div className="rounded-md border border-slate-200 bg-white p-3">
      <p className="text-slate-500">{label}</p>
      <p className={`mt-1 font-semibold ${tone === "warn" ? "text-amber-700" : "text-slate-900"}`}>{value}</p>
    </div>
  );
}

function getProviderName(quote?: Quote): string {
  if (!quote) {
    return "Route discovery";
  }
  return quote.provider?.name ?? quote.routePlan?.provider.name ?? (quote.inputToken === "USDC" ? "Direct USDC" : "Aftermath Router");
}

function getRoutePath(quote?: Quote): string[] {
  if (!quote) {
    return ["Select asset", "Quote route", "USDC escrow"];
  }
  return quote.routePlan?.path ?? quote.route ?? [quote.inputToken, "USDC", "Escrow Vault"];
}

function getRouteLegs(quote?: Quote) {
  return quote?.routePlan?.legs ?? [];
}

function getPriceImpactBps(quote?: Quote): number {
  if (!quote) {
    return 0;
  }
  return quote.priceImpactBps ?? quote.routePlan?.priceImpactBps ?? (quote.inputToken === "USDC" ? 0 : 18);
}

function getSettlementSteps(protectionWindow?: string, quote?: Quote, intent?: PaymentIntent): string[] {
  if (intent?.executionPlan?.length) {
    return intent.executionPlan.map((step) => step.label);
  }
  if (quote?.executionPlan?.length) {
    return quote.executionPlan.map((step) => step.label);
  }
  const inputToken = quote?.inputToken ?? "selected asset";
  const inputAmount = quote?.inputAmount ?? "quoted amount";
  const settlementAmount = quote?.targetAmount ?? "order total";
  return [
    `Take ${inputAmount} ${inputToken} from buyer wallet`,
    inputToken === "USDC" ? "Use USDC directly as settlement coin" : `Route ${inputToken} through DEX liquidity into USDC`,
    `Assert minimum output of ${quote?.minimumOutput ?? "quoted"} USDC after slippage guard`,
    `Lock ${settlementAmount} USDC in escrow vault`,
    `Attach protection window ${protectionWindow ?? "configured by merchant"} and settlement receipt`,
    "Index order, escrow, and dispute hooks for merchant dashboard",
  ];
}

function formatBps(bps: number): string {
  return `${(bps / 100).toFixed(2)}%`;
}


