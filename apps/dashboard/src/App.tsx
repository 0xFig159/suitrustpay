import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button, Panel, Stat } from "@suitrustpay/ui";
import { useState } from "react";
import type { Dispute, Escrow, Order } from "@suitrustpay/shared";
import {
  AlertTriangle,
  BadgeCheck,
  Copy,
  ExternalLink,
  Gavel,
  KeyRound,
  Link2,
  RotateCcw,
  Scale,
  ShieldCheck,
  TrendingUp,
  UsersRound,
  WalletCards,
  Webhook,
} from "lucide-react";
import {
  castVote,
  createDemoOrder,
  createTestnetDaoCase,
  getDashboardSummary,
  resolveDispute,
  startVoting,
  submitEvidence,
} from "./api";

const ORDER_STATUS_STYLES: Record<string, string> = {
  pending: "bg-slate-100 text-slate-700",
  escrowed: "bg-emerald-50 text-emerald-700",
  released: "bg-sky-50 text-sky-700",
  disputed: "bg-amber-50 text-amber-700",
  evidence: "bg-amber-50 text-amber-700",
  voting: "bg-violet-50 text-violet-700",
  refunded: "bg-rose-50 text-rose-700",
  failed: "bg-red-50 text-red-700",
  expired: "bg-slate-100 text-slate-600",
};

const DISPUTE_WORKFLOW = [
  { key: "proposed", label: "Proposal" },
  { key: "evidence", label: "Evidence" },
  { key: "voting", label: "Jury vote" },
  { key: "resolved", label: "Ruling" },
] as const;

function formatUsdc(amount: string | number | undefined): string {
  const value = Number(amount ?? 0);
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })
    : String(amount ?? "0.00");
}

function formatCompactUsdc(amount: string | number | undefined): string {
  const value = Number(amount ?? 0);
  return Number.isFinite(value)
    ? value.toLocaleString(undefined, { maximumFractionDigits: 0 })
    : String(amount ?? "0");
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

function getStatusClass(status: string): string {
  return ORDER_STATUS_STYLES[status] ?? "bg-slate-100 text-slate-700";
}

function getOrderStage(order: Order): string {
  if (["disputed", "evidence", "voting"].includes(order.status)) return "Dispute workflow";
  if (order.status === "escrowed") return "Escrow locked";
  if (order.status === "released") return "Merchant settled";
  if (order.status === "refunded") return "Buyer refunded";
  if (order.status === "pending") return "Awaiting checkout";
  return "Attention required";
}

function sumEscrowVolume(escrows: Escrow[], status?: Escrow["status"]): number {
  return escrows
    .filter((escrow) => (status ? escrow.status === status : true))
    .reduce((total, escrow) => total + Number(escrow.amountUsdc), 0);
}

function sumOrderVolume(orders: Order[]): number {
  return orders.reduce((total, order) => total + Number(order.amount), 0);
}

function getEscrowVolumeByOrder(escrows: Escrow[]): Record<string, number> {
  return escrows.reduce<Record<string, number>>((volumes, escrow) => {
    volumes[escrow.orderId] = (volumes[escrow.orderId] ?? 0) + Number(escrow.amountUsdc);
    return volumes;
  }, {});
}

function getDisputeProgress(dispute: Dispute): number {
  const index = DISPUTE_WORKFLOW.findIndex((step) => step.key === dispute.status);
  return index < 0 ? 0 : Math.round(((index + 1) / DISPUTE_WORKFLOW.length) * 100);
}

function getRefundPressure(dispute: Dispute): number {
  const votes = dispute.refundVotes + dispute.merchantVotes;
  return votes === 0 ? 0 : Math.round((dispute.refundVotes / votes) * 100);
}

export function App() {
  const queryClient = useQueryClient();
  const [evidenceByDispute, setEvidenceByDispute] = useState<Record<string, string>>({});
  const [jurorByDispute, setJurorByDispute] = useState<Record<string, string>>({});
  const summaryQuery = useQuery({ queryKey: ["dashboard-summary"], queryFn: getDashboardSummary });
  const refreshSummary = () => queryClient.invalidateQueries({ queryKey: ["dashboard-summary"] });
  const isDaoRoute = window.location.pathname === "/dao";
  const createOrderMutation = useMutation({
    mutationFn: () => createDemoOrder(25),
    onSuccess: refreshSummary,
  });
  const createCaseMutation = useMutation({
    mutationFn: createTestnetDaoCase,
    onSuccess: refreshSummary,
  });
  const evidenceMutation = useMutation({
    mutationFn: (disputeId: string) =>
      submitEvidence({
        disputeId,
        submitter: summary?.merchant.walletAddress ?? "0xmerchant_demo",
        walrusBlobId: evidenceByDispute[disputeId] || `walrus_demo_${disputeId}`,
        contentHash: `sha256_${disputeId}`,
        storageCost: "1000",
      }),
    onSuccess: refreshSummary,
  });
  const startVotingMutation = useMutation({
    mutationFn: (disputeId: string) => startVoting({ disputeId }),
    onSuccess: refreshSummary,
  });
  const voteMutation = useMutation({
    mutationFn: ({ disputeId, vote }: { disputeId: string; vote: "refund" | "merchant" }) =>
      castVote({ disputeId, juror: jurorByDispute[disputeId] ?? "0xneutral_juror_1", vote }),
    onSuccess: refreshSummary,
  });
  const resolveMutation = useMutation({
    mutationFn: (disputeId: string) => resolveDispute({ disputeId }),
    onSuccess: refreshSummary,
  });
  const summary = summaryQuery.data;
  const orders = summary?.orders ?? [];
  const escrows = summary?.escrows ?? [];
  const disputes = summary?.disputes ?? [];
  const payments = summary?.payments ?? [];
  const openDisputes = disputes.filter((dispute) => dispute.status !== "resolved");
  const resolvedDisputes = disputes.filter((dispute) => dispute.status === "resolved");
  const lockedEscrowVolume = sumEscrowVolume(escrows, "locked");
  const disputedEscrowVolume = sumEscrowVolume(escrows, "disputed");
  const escrowTvl = lockedEscrowVolume + disputedEscrowVolume;
  const orderGmv = sumOrderVolume(orders);
  const settledVolume = payments.reduce((total, payment) => total + Number(payment.settledAmount), 0);
  const escrowVolumeByOrder = getEscrowVolumeByOrder(escrows);
  const disputedExposure = openDisputes.reduce((total, dispute) => total + (escrowVolumeByOrder[dispute.orderId] ?? 0), 0);
  const refundableDisputes = disputes.filter((dispute) => dispute.refundVotes > dispute.merchantVotes).length;
  const evidenceRequired = disputes.filter((dispute) => dispute.status === "evidence" && dispute.evidence.length === 0).length;
  const votingQueue = disputes.filter((dispute) => dispute.status === "voting").length;
  const deliveredWebhooks = (summary?.webhooks ?? []).filter((event) => event.delivered).length;
  const pendingWebhooks = (summary?.webhooks ?? []).length - deliveredWebhooks;
  const latestWebhook = [...(summary?.webhooks ?? [])].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt))[0];
  const tokenMix = payments.reduce<Record<string, { count: number; inputAmount: number; settledAmount: number }>>((mix, payment) => {
    const bucket = mix[payment.inputToken] ?? { count: 0, inputAmount: 0, settledAmount: 0 };
    bucket.count += 1;
    bucket.inputAmount += Number(payment.inputAmount);
    bucket.settledAmount += Number(payment.settledAmount);
    mix[payment.inputToken] = bucket;
    return mix;
  }, {});
  const tokenMixEntries = Object.entries(tokenMix).sort(([, a], [, b]) => b.settledAmount - a.settledAmount);
  const conversionRate = orderGmv > 0 ? Math.round((settledVolume / orderGmv) * 100) : 0;
  const orderStatusCounts = orders.reduce<Record<string, number>>((counts, order) => {
    counts[order.status] = (counts[order.status] ?? 0) + 1;
    return counts;
  }, {});
  const paymentsByOrder = payments.reduce<Record<string, (typeof payments)[number]>>((byOrder, payment) => {
    byOrder[payment.orderId] = payment;
    return byOrder;
  }, {});

  if (isDaoRoute) {
    return (
      <main className="min-h-screen bg-slate-50 text-slate-950">
        <div className="mx-auto max-w-7xl px-5 py-6">
          <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-normal text-sky-700">SuiTrustPay DAO Court</p>
              <h1 className="mt-2 text-3xl font-semibold">Testnet dispute operations</h1>
              <p className="mt-2 max-w-3xl text-slate-600">
                Manage refund proposals from evidence intake to juror vote and final escrow ruling.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-950 hover:bg-slate-50" href="/">
                Dashboard
              </a>
              <Button disabled={createCaseMutation.isPending} onClick={() => createCaseMutation.mutate()}>
                {createCaseMutation.isPending ? "Creating case..." : "Create testnet court case"}
              </Button>
            </div>
          </header>

          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <Stat label="Open cases" tone="warning" value={(summary?.disputes ?? []).filter((item) => item.status !== "resolved").length} />
            <Stat label="Resolved cases" value={(summary?.disputes ?? []).filter((item) => item.status === "resolved").length} />
            <Stat label="Evidence records" value={(summary?.disputes ?? []).reduce((total, item) => total + item.evidence.length, 0)} />
            <Stat label="Jurors per case" value="11" />
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_360px]">
            <section className="space-y-4">
              {(summary?.disputes ?? []).map((dispute) => (
                <Panel className="space-y-4" key={dispute.id}>
                  <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-mono text-sm font-semibold">{dispute.id}</h2>
                        <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">{dispute.status}</span>
                      </div>
                      <p className="mt-2 text-sm text-slate-600">{dispute.reason}</p>
                      <p className="mt-2 font-mono text-xs text-slate-500">Order {dispute.orderId} / Escrow {dispute.escrowId}</p>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center text-xs md:w-64">
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-slate-500">Evidence</p>
                        <p className="mt-1 font-semibold">{dispute.evidence.length}</p>
                      </div>
                      <div className="rounded-md bg-emerald-50 p-2">
                        <p className="text-emerald-700">Refund</p>
                        <p className="mt-1 font-semibold">{dispute.refundVotes}</p>
                      </div>
                      <div className="rounded-md bg-sky-50 p-2">
                        <p className="text-sky-700">Merchant</p>
                        <p className="mt-1 font-semibold">{dispute.merchantVotes}</p>
                      </div>
                    </div>
                  </div>

                  <div className="grid gap-2 text-xs md:grid-cols-4">
                    {["proposed", "evidence", "voting", "resolved"].map((step) => (
                      <div
                        className={`rounded-md border p-3 ${
                          dispute.status === step ? "border-sky-300 bg-sky-50 text-sky-800" : "border-slate-200 bg-white text-slate-500"
                        }`}
                        key={step}
                      >
                        {step}
                      </div>
                    ))}
                  </div>

                  {dispute.status === "evidence" ? (
                    <div className="grid gap-3 md:grid-cols-[1fr_auto_auto]">
                      <input
                        className="h-10 rounded-md border border-slate-200 px-3 text-sm outline-none focus:ring-2 focus:ring-sky-500"
                        onChange={(event) =>
                          setEvidenceByDispute((current) => ({ ...current, [dispute.id]: event.target.value }))
                        }
                        placeholder="Walrus blob ID"
                        value={evidenceByDispute[dispute.id] ?? ""}
                      />
                      <Button disabled={evidenceMutation.isPending} onClick={() => evidenceMutation.mutate(dispute.id)} variant="secondary">
                        Submit evidence
                      </Button>
                      <Button disabled={startVotingMutation.isPending || dispute.evidence.length === 0} onClick={() => startVotingMutation.mutate(dispute.id)}>
                        Start voting
                      </Button>
                    </div>
                  ) : null}

                  {dispute.status === "voting" ? (
                    <div className="space-y-3">
                      <select
                        className="h-10 w-full rounded-md border border-slate-200 bg-white px-3 text-sm outline-none focus:ring-2 focus:ring-sky-500"
                        onChange={(event) =>
                          setJurorByDispute((current) => ({ ...current, [dispute.id]: event.target.value }))
                        }
                        value={jurorByDispute[dispute.id] ?? "0xneutral_juror_1"}
                      >
                        {dispute.jury.map((juror) => (
                          <option key={juror.address} value={juror.address}>
                            {juror.role} / {juror.address} / rep {juror.reputationScore}
                          </option>
                        ))}
                      </select>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <Button disabled={voteMutation.isPending} onClick={() => voteMutation.mutate({ disputeId: dispute.id, vote: "refund" })} variant="secondary">
                          Vote refund
                        </Button>
                        <Button disabled={voteMutation.isPending} onClick={() => voteMutation.mutate({ disputeId: dispute.id, vote: "merchant" })} variant="secondary">
                          Vote merchant
                        </Button>
                        <Button disabled={resolveMutation.isPending || dispute.refundVotes + dispute.merchantVotes === 0} onClick={() => resolveMutation.mutate(dispute.id)}>
                          Execute ruling
                        </Button>
                      </div>
                    </div>
                  ) : null}

                  <div className="grid gap-4 lg:grid-cols-2">
                    <div>
                      <p className="text-sm font-medium">Jury pool</p>
                      <div className="mt-2 max-h-44 overflow-auto rounded-md border border-slate-200">
                        {dispute.jury.map((juror) => (
                          <div className="flex items-center justify-between border-b border-slate-100 px-3 py-2 text-xs last:border-b-0" key={juror.address}>
                            <span className="capitalize text-slate-600">{juror.role}</span>
                            <span className="truncate px-3 font-mono text-slate-500">{juror.address}</span>
                            <span className="font-semibold">{juror.reputationScore}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    <div>
                      <p className="text-sm font-medium">Walrus evidence</p>
                      <div className="mt-2 space-y-2">
                        {dispute.evidence.map((evidence) => (
                          <div className="rounded-md border border-slate-200 bg-slate-50 p-3 text-xs" key={evidence.id}>
                            <p className="font-mono text-slate-700">{evidence.walrusBlobId}</p>
                            <p className="mt-1 font-mono text-slate-500">{evidence.contentHash}</p>
                            <p className="mt-1 text-slate-500">Storage cost: {evidence.storageCost}</p>
                          </div>
                        ))}
                        {dispute.evidence.length === 0 ? <p className="text-sm text-slate-500">No evidence submitted yet.</p> : null}
                      </div>
                    </div>
                  </div>
                </Panel>
              ))}

              {summary?.disputes.length === 0 ? (
                <Panel className="text-center">
                  <Gavel className="mx-auto text-slate-400" size={28} />
                  <h2 className="mt-3 text-lg font-semibold">No DAO cases yet</h2>
                  <p className="mx-auto mt-2 max-w-xl text-sm text-slate-500">
                    Create a testnet court case to exercise evidence submission, jury voting, and settlement resolution.
                  </p>
                  <Button className="mt-4" disabled={createCaseMutation.isPending} onClick={() => createCaseMutation.mutate()}>
                    Create testnet court case
                  </Button>
                </Panel>
              ) : null}
            </section>

            <aside className="space-y-4">
              <Panel>
                <div className="flex items-center gap-3">
                  <ShieldCheck size={20} />
                  <h2 className="text-lg font-semibold">Sui testnet</h2>
                </div>
                <div className="mt-4 space-y-3 text-sm">
                  <div>
                    <p className="text-slate-500">Package</p>
                    <p className="break-all font-mono text-xs">0xf63c56f580f19106921e01e06366e02b14a91aa7ced82380c3e515ef3e150547</p>
                  </div>
                  <div>
                    <p className="text-slate-500">ProtocolConfig</p>
                    <p className="break-all font-mono text-xs">0xc157aa52e56e8cb4c6bf685d0efe20266f3a1c424d241cbb5961d504540cfb9a</p>
                  </div>
                </div>
              </Panel>
              <Panel>
                <div className="flex items-center gap-3">
                  <UsersRound size={20} />
                  <h2 className="text-lg font-semibold">Court policy</h2>
                </div>
                <ul className="mt-3 space-y-2 text-sm text-slate-600">
                  <li>5 buyer-side jurors</li>
                  <li>5 merchant-side jurors</li>
                  <li>1 neutral juror</li>
                  <li>Walrus blob ID and content hash required before voting</li>
                </ul>
              </Panel>
              {(createCaseMutation.error || evidenceMutation.error || startVotingMutation.error || voteMutation.error || resolveMutation.error) ? (
                <Panel className="border-red-200 bg-red-50 text-sm text-red-700">
                  {createCaseMutation.error?.message ||
                    evidenceMutation.error?.message ||
                    startVotingMutation.error?.message ||
                    voteMutation.error?.message ||
                    resolveMutation.error?.message}
                </Panel>
              ) : null}
            </aside>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-slate-50 text-slate-950">
      <div className="mx-auto flex max-w-7xl gap-6 px-5 py-6">
        <aside className="hidden w-64 shrink-0 lg:block">
          <div className="sticky top-6">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-950 text-white">
                ST
              </div>
              <div>
                <p className="font-semibold">SuiTrustPay</p>
                <p className="text-sm text-slate-500">Escrow Operations</p>
              </div>
            </div>
            <nav className="mt-8 space-y-1 text-sm">
              {[
                ["Operations", "#overview"],
                ["Routing ledger", "#payments"],
                ["Token mix", "#token-mix"],
                ["Orders", "#orders"],
                ["Escrow vault", "#escrow"],
                ["Risk & refunds", "#disputes"],
                ["DAO Court", "/dao"],
                ["Reconciliation", "#webhooks"],
                ["Developers", "#developers"],
              ].map(([item, href]) => (
                <a className="flex rounded-md px-3 py-2 font-medium text-slate-700 hover:bg-white" href={href} key={item}>
                  {item}
                </a>
              ))}
            </nav>
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="flex flex-col justify-between gap-4 border-b border-slate-200 pb-6 md:flex-row md:items-center">
            <div>
              <p className="text-sm font-semibold uppercase tracking-normal text-sky-700">Multi-asset escrow operations</p>
              <h1 className="mt-2 text-3xl font-semibold">Revenue-grade settlement control tower</h1>
              <p className="mt-2 max-w-2xl text-slate-600">
                Track GMV, DEX-routed multi-asset payments, USDC escrow custody, dispute exposure, refund decisions, and webhook reconciliation from one merchant console.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-950 hover:bg-slate-50"
                href="http://localhost:5173"
              >
                Checkout home
              </a>
              <a
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-950 hover:bg-slate-50"
                href="/docs"
              >
                Docs
              </a>
              <a
                className="inline-flex h-10 items-center justify-center rounded-md border border-slate-200 bg-white px-4 text-sm font-medium text-slate-950 hover:bg-slate-50"
                href="/dao"
              >
                DAO court
              </a>
              <Button disabled={createOrderMutation.isPending} onClick={() => createOrderMutation.mutate()}>
                Create protected order
              </Button>
            </div>
          </header>

          <div className="mt-6 grid gap-4 md:grid-cols-4">
            <Stat label="GMV" value={`$${formatCompactUsdc(orderGmv)}`} />
            <Stat label="USDC settled volume" tone="success" value={`$${formatCompactUsdc(settledVolume)}`} />
            <Stat label="Escrow TVL" value={`$${formatCompactUsdc(escrowTvl)}`} />
            <Stat label="Disputed exposure" tone="warning" value={`$${formatCompactUsdc(disputedExposure)}`} />
          </div>

          <Panel className="mt-6" id="overview">
            <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-start">
              <div>
                <div className="flex items-center gap-3">
                  <TrendingUp size={20} />
                  <h2 className="text-lg font-semibold">Commercial settlement health</h2>
                </div>
                <p className="mt-2 max-w-2xl text-sm text-slate-500">
                  Frontend aggregation over the current summary feed: every order starts as USDC GMV, every payment records its input token, and settlement is normalized into USDC escrow.
                </p>
              </div>
              <div className="grid min-w-0 gap-2 text-xs sm:grid-cols-5 lg:w-[620px]">
                {["pending", "escrowed", "disputed", "released", "refunded"].map((status) => (
                  <div className="rounded-md border border-slate-200 bg-white p-3" key={status}>
                    <p className="capitalize text-slate-500">{status}</p>
                    <p className="mt-1 text-lg font-semibold">{orderStatusCounts[status] ?? 0}</p>
                  </div>
                ))}
              </div>
            </div>
            <div className="mt-5 grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-4">
                <div className="flex items-center gap-2 text-sm font-medium text-emerald-800">
                  <ShieldCheck size={16} /> USDC escrow coverage
                </div>
                <p className="mt-2 text-2xl font-semibold">${formatUsdc(escrowTvl)}</p>
                <p className="mt-1 text-xs text-emerald-700">
                  ${formatUsdc(lockedEscrowVolume)} locked / ${formatUsdc(disputedEscrowVolume)} isolated for disputes
                </p>
              </div>
              <div className="rounded-lg border border-amber-100 bg-amber-50 p-4">
                <div className="flex items-center gap-2 text-sm font-medium text-amber-800">
                  <AlertTriangle size={16} /> Risk queue
                </div>
                <p className="mt-2 text-2xl font-semibold">{openDisputes.length}</p>
                <p className="mt-1 text-xs text-amber-700">
                  {evidenceRequired} need evidence / {votingQueue} awaiting DAO vote / {resolvedDisputes.length} resolved
                </p>
              </div>
              <div className="rounded-lg border border-sky-100 bg-sky-50 p-4">
                <div className="flex items-center gap-2 text-sm font-medium text-sky-800">
                  <RotateCcw size={16} /> Settlement conversion
                </div>
                <p className="mt-2 text-2xl font-semibold">{conversionRate}%</p>
                <p className="mt-1 text-xs text-sky-700">
                  ${formatUsdc(settledVolume)} settled from {payments.length} routed payments
                </p>
              </div>
            </div>
          </Panel>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1fr_360px]">
            <Panel id="orders">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h2 className="text-lg font-semibold">Protected commerce pipeline</h2>
                  <p className="mt-1 text-sm text-slate-500">Order lifecycle from checkout creation to escrow, dispute, release, or refund.</p>
                </div>
              </div>
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="border-b border-slate-200 text-xs uppercase tracking-normal text-slate-500">
                    <tr>
                      <th className="py-3">Order</th>
                      <th className="py-3">GMV</th>
                      <th className="py-3">Route</th>
                      <th className="py-3">Stage</th>
                      <th className="py-3">Status</th>
                      <th className="py-3">Checkout</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(summary?.orders ?? []).map((order) => (
                      <tr key={order.id}>
                        <td className="py-3 font-mono text-xs">{order.id}</td>
                        <td className="py-3">{order.amount} USDC</td>
                        <td className="py-3">
                          {paymentsByOrder[order.id]
                            ? `${paymentsByOrder[order.id].inputToken} → USDC`
                            : "Awaiting payment"}
                        </td>
                        <td className="py-3">{getOrderStage(order)}</td>
                        <td className="py-3">
                          <span className={`rounded-full px-2 py-1 text-xs font-medium ${getStatusClass(order.status)}`}>
                            {order.status}
                          </span>
                        </td>
                        <td className="py-3">
                          <a className="inline-flex items-center gap-1 text-sky-700" href={order.checkoutUrl}>
                            Open <ExternalLink size={14} />
                          </a>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>

            <div className="space-y-6">
              <Panel id="token-mix">
                <div className="flex items-center gap-3">
                  <Scale size={20} />
                  <h2 className="text-lg font-semibold">Token mix</h2>
                </div>
                <p className="mt-2 text-sm text-slate-500">Accepted assets are normalized through DEX routing into USDC escrow.</p>
                <div className="mt-4 space-y-3">
                  {tokenMixEntries.map(([token, mix]) => (
                    <div className="rounded-md border border-slate-200 p-3 text-sm" key={token}>
                      <div className="flex items-center justify-between">
                        <span className="font-semibold">{token}</span>
                        <span className="text-slate-500">{mix.count} payments</span>
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-sky-600"
                          style={{ width: `${settledVolume > 0 ? Math.max(6, Math.round((mix.settledAmount / settledVolume) * 100)) : 0}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs text-slate-500">
                        {formatUsdc(mix.inputAmount)} {token} in / ${formatUsdc(mix.settledAmount)} USDC settled
                      </p>
                    </div>
                  ))}
                  {tokenMixEntries.length === 0 ? <p className="text-sm text-slate-500">No routed payments yet.</p> : null}
                </div>
              </Panel>

              <Panel id="developers">
                <div className="flex items-center gap-3">
                  <KeyRound size={20} />
                  <h2 className="text-lg font-semibold">API key</h2>
                </div>
                <div className="mt-4 rounded-md bg-slate-950 p-3 font-mono text-sm text-white">
                  {summary?.merchant.apiKeyPreview ?? "sk_live_..."}
                </div>
                <Button className="mt-4 w-full" variant="secondary">
                  <Copy size={16} /> Copy SDK snippet
                </Button>
              </Panel>

              <Panel>
                <div className="flex items-center gap-3">
                  <WalletCards size={20} />
                  <h2 className="text-lg font-semibold">Settlement wallet</h2>
                </div>
                <p className="mt-3 break-all font-mono text-sm text-slate-600">
                  {summary?.merchant.walletAddress ?? "0x..."}
                </p>
              </Panel>

              <Panel id="reputation">
                <div className="flex items-center gap-3">
                  <BadgeCheck size={20} />
                  <h2 className="text-lg font-semibold">Reputation</h2>
                </div>
                <div className="mt-4 space-y-3">
                  {(summary?.reputation ?? []).map((profile) => (
                    <div className="rounded-md border border-slate-200 p-3 text-sm" key={`${profile.role}-${profile.owner}`}>
                      <div className="flex items-center justify-between">
                        <span className="font-medium capitalize">{profile.role}</span>
                        <span className="font-semibold">{profile.reputationScore}</span>
                      </div>
                      <p className="mt-1 truncate font-mono text-xs text-slate-500">{profile.owner}</p>
                    </div>
                  ))}
                </div>
              </Panel>
            </div>
          </div>

          <div className="mt-6 grid gap-6 lg:grid-cols-2">
            <Panel id="escrow">
              <div className="flex items-center gap-3">
                <ShieldCheck size={20} />
                <h2 className="text-lg font-semibold">USDC escrow vault</h2>
              </div>
              <p className="mt-2 text-sm text-slate-500">
                Custody objects stay denominated in USDC after asset conversion, with disputed balances isolated from releasable TVL.
              </p>
              <div className="mt-4 grid gap-3">
                {(summary?.escrows ?? []).map((escrow) => (
                  <div className="rounded-md border border-slate-200 p-4 text-sm" key={escrow.id}>
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-mono text-xs">{escrow.id}</span>
                      <span
                        className={`rounded-full px-2 py-1 text-xs font-medium ${
                          escrow.status === "disputed" ? "bg-amber-50 text-amber-700" : "bg-emerald-50 text-emerald-700"
                        }`}
                      >
                        {escrow.status}
                      </span>
                    </div>
                    <p className="mt-2">{escrow.amountUsdc} USDC locked until {formatDateTime(escrow.releaseTime)}</p>
                    <p className="mt-1 font-mono text-xs text-slate-500">Order {escrow.orderId}</p>
                  </div>
                ))}
                {summary?.escrows.length === 0 ? <p className="text-sm text-slate-500">No escrowed funds yet.</p> : null}
              </div>
            </Panel>

            <Panel id="disputes">
              <div className="flex items-center gap-3">
                <Gavel size={20} />
                <h2 className="text-lg font-semibold">Risk & refund operations</h2>
              </div>
              <p className="mt-2 text-sm text-slate-500">
                Refund proposals retain Walrus evidence, juror votes, and final ruling state beside the affected escrow.
              </p>
              <div className="mt-4 grid grid-cols-3 gap-2 text-xs">
                <div className="rounded-md bg-amber-50 p-2">
                  <p className="text-amber-700">Open</p>
                  <p className="mt-1 text-lg font-semibold">{openDisputes.length}</p>
                </div>
                <div className="rounded-md bg-sky-50 p-2">
                  <p className="text-sky-700">Refund leaning</p>
                  <p className="mt-1 text-lg font-semibold">{refundableDisputes}</p>
                </div>
                <div className="rounded-md bg-slate-50 p-2">
                  <p className="text-slate-500">Exposure</p>
                  <p className="mt-1 text-lg font-semibold">${formatCompactUsdc(disputedExposure)}</p>
                </div>
              </div>
              <a className="mt-3 inline-flex text-sm font-medium text-sky-700" href="/dao">
                Open DAO operations console
              </a>
              <div className="mt-4 grid gap-3">
                {(summary?.disputes ?? []).map((dispute) => (
                  <div className="rounded-md border border-slate-200 p-4 text-sm" key={dispute.id}>
                    <div className="flex items-center justify-between gap-4">
                      <span className="font-mono text-xs">{dispute.id}</span>
                      <span className="rounded-full bg-amber-50 px-2 py-1 text-xs font-medium text-amber-700">{dispute.status}</span>
                    </div>
                    <p className="mt-2 text-slate-600">{dispute.reason}</p>
                    <div className="mt-3">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span>Workflow progress</span>
                        <span>{getDisputeProgress(dispute)}%</span>
                      </div>
                      <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-amber-500" style={{ width: `${getDisputeProgress(dispute)}%` }} />
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                      <div className="rounded-md bg-slate-50 p-2">
                        <p className="text-slate-500">Evidence</p>
                        <p className="mt-1 font-semibold">{dispute.evidence.length}</p>
                      </div>
                      <div className="rounded-md bg-emerald-50 p-2">
                        <p className="text-emerald-700">Refund</p>
                        <p className="mt-1 font-semibold">{dispute.refundVotes}</p>
                      </div>
                      <div className="rounded-md bg-sky-50 p-2">
                        <p className="text-sky-700">Merchant</p>
                        <p className="mt-1 font-semibold">{dispute.merchantVotes}</p>
                      </div>
                    </div>
                    <p className="mt-3 text-xs text-slate-500">
                      Refund pressure {getRefundPressure(dispute)}% · Jury: 5 buyers, 5 merchants, 1 neutral
                    </p>

                    {dispute.status === "evidence" ? (
                      <div className="mt-3 space-y-2">
                        <input
                          className="h-10 w-full rounded-md border border-slate-200 px-3 text-sm outline-none focus:ring-2 focus:ring-sky-500"
                          onChange={(event) =>
                            setEvidenceByDispute((current) => ({ ...current, [dispute.id]: event.target.value }))
                          }
                          placeholder="Walrus blob ID"
                          value={evidenceByDispute[dispute.id] ?? ""}
                        />
                        <div className="grid gap-2 sm:grid-cols-2">
                          <Button
                            disabled={evidenceMutation.isPending}
                            onClick={() => evidenceMutation.mutate(dispute.id)}
                            variant="secondary"
                          >
                            Submit evidence
                          </Button>
                          <Button
                            disabled={startVotingMutation.isPending || dispute.evidence.length === 0}
                            onClick={() => startVotingMutation.mutate(dispute.id)}
                          >
                            Start voting
                          </Button>
                        </div>
                      </div>
                    ) : null}

                    {dispute.status === "voting" ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        <Button
                          disabled={voteMutation.isPending}
                          onClick={() => voteMutation.mutate({ disputeId: dispute.id, vote: "refund" })}
                          variant="secondary"
                        >
                          Vote refund
                        </Button>
                        <Button
                          disabled={voteMutation.isPending}
                          onClick={() => voteMutation.mutate({ disputeId: dispute.id, vote: "merchant" })}
                          variant="secondary"
                        >
                          Vote merchant
                        </Button>
                        <Button disabled={resolveMutation.isPending} onClick={() => resolveMutation.mutate(dispute.id)}>
                          Execute ruling
                        </Button>
                      </div>
                    ) : null}

                    {dispute.evidence.length > 0 ? (
                      <div className="mt-3 space-y-2">
                        {dispute.evidence.map((evidence) => (
                          <div className="rounded-md bg-slate-50 p-2 text-xs" key={evidence.id}>
                            <p className="font-mono text-slate-700">{evidence.walrusBlobId}</p>
                            <p className="mt-1 text-slate-500">{evidence.contentHash}</p>
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
                {summary?.disputes.length === 0 ? <p className="text-sm text-slate-500">No refund proposals opened.</p> : null}
              </div>
              {(evidenceMutation.error || startVotingMutation.error || voteMutation.error || resolveMutation.error) ? (
                <div className="mt-3 rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700">
                  {evidenceMutation.error?.message ||
                    startVotingMutation.error?.message ||
                    voteMutation.error?.message ||
                    resolveMutation.error?.message}
                </div>
              ) : null}
            </Panel>
          </div>

          <Panel className="mt-6" id="payments">
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
              <div>
                <div className="flex items-center gap-3">
                  <Scale size={20} />
                  <h2 className="text-lg font-semibold">Payment routing ledger</h2>
                </div>
                <p className="mt-2 text-sm text-slate-500">
                  Multi-asset inputs are recorded beside the USDC settlement amount, transaction digest, and escrow linkage for reconciliation.
                </p>
              </div>
              <div className="rounded-md bg-slate-950 px-4 py-3 text-sm text-white">
                <p className="text-slate-300">Settled via DEX → USDC escrow</p>
                <p className="mt-1 text-xl font-semibold">${formatUsdc(settledVolume)}</p>
              </div>
            </div>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 text-xs uppercase tracking-normal text-slate-500">
                  <tr>
                    <th className="py-3">Payment</th>
                    <th className="py-3">Input</th>
                    <th className="py-3">Settlement</th>
                    <th className="py-3">Order</th>
                    <th className="py-3">Digest</th>
                    <th className="py-3">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
              {(summary?.payments ?? []).map((payment) => (
                <tr key={payment.id}>
                  <td className="py-3 font-mono text-xs">{payment.id}</td>
                  <td className="py-3">
                    {payment.inputAmount} {payment.inputToken}
                  </td>
                  <td className="py-3">{payment.settledAmount} USDC</td>
                  <td className="py-3 font-mono text-xs">{payment.orderId}</td>
                  <td className="max-w-[180px] truncate py-3 font-mono text-xs text-slate-500">{payment.txDigest}</td>
                  <td className="py-3 text-xs text-slate-500">{formatDateTime(payment.createdAt)}</td>
                </tr>
              ))}
                </tbody>
              </table>
              {summary?.payments.length === 0 ? <p className="py-4 text-sm text-slate-500">No escrow transactions yet.</p> : null}
            </div>
          </Panel>

          <Panel className="mt-6" id="webhooks">
            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
              <div>
                <div className="flex items-center gap-3">
                  <Webhook size={20} />
                  <h2 className="text-lg font-semibold">Webhook & reconciliation</h2>
                </div>
                <p className="mt-3 break-all text-sm text-slate-600">{summary?.merchant.webhookUrl ?? "Not configured"}</p>
              </div>
              <div className="grid grid-cols-3 gap-2 text-xs md:w-[360px]">
                <div className="rounded-md bg-emerald-50 p-2">
                  <p className="text-emerald-700">Delivered</p>
                  <p className="mt-1 text-lg font-semibold">{deliveredWebhooks}</p>
                </div>
                <div className="rounded-md bg-amber-50 p-2">
                  <p className="text-amber-700">Pending</p>
                  <p className="mt-1 text-lg font-semibold">{pendingWebhooks}</p>
                </div>
                <div className="rounded-md bg-slate-50 p-2">
                  <p className="text-slate-500">Latest</p>
                  <p className="mt-1 text-xs font-semibold">{latestWebhook ? formatDateTime(latestWebhook.createdAt) : "None"}</p>
                </div>
              </div>
            </div>
            <div className="mt-4 grid gap-3 md:grid-cols-2">
              {(summary?.webhooks ?? []).map((event) => (
                <div className="rounded-md border border-slate-200 p-3 text-sm" key={event.id}>
                  <div className="flex items-center justify-between">
                    <span className="font-medium">{event.type}</span>
                    <span
                      className={`rounded-full px-2 py-1 text-xs font-medium ${
                        event.delivered ? "bg-emerald-50 text-emerald-700" : "bg-amber-50 text-amber-700"
                      }`}
                    >
                      {event.delivered ? "delivered" : "retrying"}
                    </span>
                  </div>
                  <p className="mt-2 text-xs text-slate-500">
                    {event.amount} {event.currency} · order {event.orderId} · {formatDateTime(event.createdAt)}
                  </p>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    <Link2 className="mr-1 inline" size={12} />
                    {event.signature.slice(0, 24)}...
                  </p>
                </div>
              ))}
            </div>
          </Panel>
        </section>
      </div>
    </main>
  );
}
