"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { CreditCard, KeyRound, Plus, Wallet } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import type { billingOverview, listPlans, walletLedger } from "@/server/billing";

type Overview = Awaited<ReturnType<typeof billingOverview>>;
type Plan = Awaited<ReturnType<typeof listPlans>>[number];
type Ledger = Awaited<ReturnType<typeof walletLedger>>;
type Licence = Overview["licences"][number];

const inr = (v: string | number | null) =>
  v == null ? "—" : `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const day = (d: Date | string) => format(new Date(d), "d MMM yyyy");
const msg = (e: unknown, f: string) => (e instanceof ApiClientError ? e.message : f);
const newKey = () => crypto.randomUUID().replaceAll("-", "");
const FEATURE: Record<string, string> = { seats: "Seats", job_posts: "Job posts", profile_downloads: "Profile downloads", outreach_messages: "Outreach messages" };
const STATE_TONE = { active: "success", scheduled: "info", suspended: "danger", expired: "neutral" } as const;
const REASON: Record<string, string> = {
  wallet_recharge: "Payment received", profile_download: "Profile downloads", outreach_message: "Outreach messages",
  job_boost: "Job boost", refund: "Refund", admin_adjustment: "Adjustment by Talentra",
};

export function BillingWorkspace({ overview: o, plans }: { overview: Overview; plans?: Plan[] }) {
  const orgId = o.organisation.id;
  return (
    <div className="space-y-6">
      {!o.canAdminister && (
        <p className="rounded-md border border-line bg-ink-50 px-4 py-3 text-sm text-fg-muted">
          Online payment is not available yet. To change your plan, add seats or top up the wallet, contact Talentra
          ([CONFIRM: billing contact]). Payments recorded by the Talentra team appear here.
        </p>
      )}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <SubscriptionCard o={o} plans={plans} />
        <WalletCard o={o} />
      </div>
      <LicencesCard o={o} />
      {/* Remounts (and reloads) whenever the balance changes after a payment or adjustment. */}
      <LedgerCard key={o.wallet.balance} orgId={orgId} />
    </div>
  );
}

// ------------------------------------------------------------------------------------ subscription
function SubscriptionCard({ o, plans }: { o: Overview; plans?: Plan[] }) {
  const router = useRouter();
  const [starting, setStarting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const s = o.subscription;

  async function cancel() {
    try {
      await api(`/api/admin/subscriptions/${s!.id}`, { method: "DELETE" });
      toast.success("Subscription cancelled");
      setCancelling(false);
      router.refresh();
    } catch (e) {
      toast.error(msg(e, "Could not cancel"));
    }
  }

  return (
    <Card>
      <CardHeader
        title="Plan"
        description={s ? `${s.subscriptionPlan.name} · ${inr(s.subscriptionPlan.price)} ${s.subscriptionPlan.interval} · ${day(s.currentPeriodStart)} to ${day(s.currentPeriodEnd)}` : "No active subscription."}
        action={
          <div className="flex gap-2">
            {s && <Badge tone={s.status === "active" ? "success" : "warning"} className="capitalize">{s.status.replace("_", " ")}</Badge>}
            {o.canAdminister && plans && <Button size="sm" variant="secondary" onClick={() => setStarting(true)}>{s ? "Change plan" : "Start plan"}</Button>}
            {o.canAdminister && s && <Button size="sm" variant="ghost" onClick={() => setCancelling(true)}>Cancel</Button>}
          </div>
        }
      />
      <CardBody>
        {!s ? (
          <p className="text-sm text-fg-muted">Usage limits appear once a plan is active.</p>
        ) : (
          <Table>
            <THead><tr><TH>Included</TH><TH className="text-right">Used this period</TH><TH className="text-right">Limit</TH></tr></THead>
            <tbody>
              {s.entitlements.map((e) => (
                <TR key={e.feature}>
                  <TD>{FEATURE[e.feature] ?? e.feature}</TD>
                  <TD className="text-right tabular-nums">{e.used == null ? <span className="text-fg-subtle">Not tracked yet</span> : e.used.toLocaleString("en-IN")}</TD>
                  <TD className="text-right tabular-nums">
                    {e.quantity === -1 ? "Unlimited" : e.quantity.toLocaleString("en-IN")}
                    {e.used != null && e.quantity !== -1 && e.used > e.quantity && <Badge tone="danger" className="ml-2">Over</Badge>}
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </CardBody>
      {starting && plans && <StartPlanDialog orgId={o.organisation.id} plans={plans} onClose={() => setStarting(false)} />}
      <ConfirmDialog open={cancelling} onOpenChange={setCancelling} title="Cancel this subscription?" description="It ends now. Licences stay until their own end dates." confirmLabel="Cancel subscription" tone="danger" onConfirm={cancel} />
    </Card>
  );
}

function StartPlanDialog({ orgId, plans, onClose }: { orgId: string; plans: Plan[]; onClose: () => void }) {
  const router = useRouter();
  const active = plans.filter((p) => p.isActive);
  const [f, setF] = useState(() => ({
    planId: active[0]?.id ?? "", status: "active",
    periodStart: format(new Date(), "yyyy-MM-dd"), periodEnd: format(new Date(Date.now() + 30 * 86_400_000), "yyyy-MM-dd"),
  }));
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/admin/organisations/${orgId}/subscription`, { method: "POST", body: f });
      toast.success("Plan started");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(msg(err, "Could not start the plan"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Start a plan" description="Replaces the current subscription, which is cancelled. Record the payment separately when it is received.">
        <form onSubmit={save} className="space-y-3">
          <Field label="Plan" htmlFor="sp-plan">
            <Select id="sp-plan" value={f.planId} onChange={(e) => setF({ ...f, planId: e.target.value })} required>
              {active.map((p) => <option key={p.id} value={p.id}>{p.name} ({p.audience}) · {inr(p.price)} {p.interval}</option>)}
            </Select>
          </Field>
          <Field label="Status" htmlFor="sp-status">
            <Select id="sp-status" value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              <option value="active">Active</option>
              <option value="trialing">Trial</option>
            </Select>
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" htmlFor="sp-start"><Input id="sp-start" type="date" value={f.periodStart} onChange={(e) => setF({ ...f, periodStart: e.target.value })} required /></Field>
            <Field label="Ends" htmlFor="sp-end"><Input id="sp-end" type="date" value={f.periodEnd} onChange={(e) => setF({ ...f, periodEnd: e.target.value })} required /></Field>
          </div>
          <Button type="submit" loading={busy}>Start plan</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------ wallet
function WalletCard({ o }: { o: Overview }) {
  const [dialog, setDialog] = useState<"payment" | "adjust" | null>(null);
  return (
    <Card>
      <CardHeader title="Wallet" description="Credits for profile downloads and outreach." />
      <CardBody className="space-y-4">
        <p className="flex items-center gap-2 text-3xl font-semibold tabular-nums text-fg"><Wallet className="size-6 text-fg-subtle" aria-hidden /> {inr(o.wallet.balance)}</p>
        {o.canAdminister && (
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" onClick={() => setDialog("payment")}><CreditCard /> Record payment</Button>
            <Button size="sm" variant="ghost" onClick={() => setDialog("adjust")}>Adjust</Button>
          </div>
        )}
        {o.payments.length > 0 && (
          <div className="space-y-1 text-sm">
            <h3 className="font-medium text-fg">Recent payments</h3>
            {o.payments.slice(0, 5).map((p) => (
              <p key={p.id} className="flex justify-between gap-2 text-fg-muted">
                <span>{day(p.createdAt)} · {p.provider === "manual" ? `recorded by ${p.recordedBy?.fullName ?? "Talentra"}` : p.provider === "dev-sandbox" ? "demo data" : p.provider}</span>
                <span className="tabular-nums text-fg">{inr(p.amount)}</span>
              </p>
            ))}
          </div>
        )}
      </CardBody>
      {dialog && <MoneyDialog kind={dialog} orgId={o.organisation.id} onClose={() => setDialog(null)} />}
    </Card>
  );
}

function MoneyDialog({ kind, orgId, onClose }: { kind: "payment" | "adjust"; orgId: string; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ amount: "", reference: "", note: "" });
  const [idempotencyKey] = useState(newKey); // one key per dialog: a double click cannot post twice
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (kind === "payment") {
        await api(`/api/admin/organisations/${orgId}/payments`, { method: "POST", body: { amount: f.amount, reference: f.reference, note: f.note || undefined, idempotencyKey } });
        toast.success("Payment recorded and wallet credited");
      } else {
        await api(`/api/admin/organisations/${orgId}/wallet`, { method: "POST", body: { amount: f.amount, note: f.note, idempotencyKey } });
        toast.success("Adjustment posted");
      }
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(msg(err, "Could not save"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        title={kind === "payment" ? "Record a payment" : "Adjust the wallet"}
        description={kind === "payment" ? "For money already received outside the platform, such as a bank transfer. You are named on the record." : "Adds a new signed entry. Entries are never edited; use a minus sign to deduct."}
      >
        <form onSubmit={save} className="space-y-3">
          <Field label="Amount (₹)" htmlFor="m-amount" hint={kind === "adjust" ? "e.g. 500 or -500" : "e.g. 25000"}>
            <Input id="m-amount" inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required />
          </Field>
          {kind === "payment" && (
            <Field label="Payment reference" htmlFor="m-ref" hint="Bank UTR or cheque number">
              <Input id="m-ref" value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} required minLength={4} maxLength={120} />
            </Field>
          )}
          <Field label={kind === "adjust" ? "Reason" : "Note (optional)"} htmlFor="m-note">
            <Textarea id="m-note" rows={2} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} required={kind === "adjust"} minLength={kind === "adjust" ? 5 : undefined} maxLength={300} />
          </Field>
          <Button type="submit" loading={busy}>{kind === "payment" ? "Record payment" : "Post adjustment"}</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------------------------------- licences
function LicencesCard({ o }: { o: Overview }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Licence | "new" | null>(null);
  const [assigning, setAssigning] = useState<Licence | null>(null);

  async function release(seatId: string, name: string) {
    try {
      await api(`/api/organisations/${o.organisation.id}/seats/${seatId}`, { method: "DELETE" });
      toast.success(`${name}'s seat released`);
      router.refresh();
    } catch (e) {
      toast.error(msg(e, "Could not release the seat"));
    }
  }

  return (
    <Card>
      <CardHeader
        title="Licences and seats"
        description="A seat sets how many devices and sessions a person may use at once."
        action={o.canAdminister && <Button size="sm" variant="secondary" onClick={() => setEditing("new")}><Plus /> Licence</Button>}
      />
      <CardBody className="space-y-5">
        {o.licences.length === 0 && <p className="text-sm text-fg-muted">No licences yet.</p>}
        {o.licences.map((l) => (
          <section key={l.id} aria-label={l.name} className="space-y-2 rounded-lg border border-line p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="flex items-center gap-2 font-medium text-fg"><KeyRound className="size-4 text-fg-subtle" aria-hidden /> {l.name} <Badge tone={STATE_TONE[l.state]} className="capitalize">{l.state}</Badge></h3>
                <p className="text-xs text-fg-muted">
                  {l.seats.length} of {l.seatLimit} seats · {l.devicesPerUser} devices and {l.sessionsPerUser} sessions per person · {day(l.validFrom)} to {day(l.validTo)}
                </p>
              </div>
              <div className="flex gap-2">
                {o.canManageSeats && l.state === "active" && l.seats.length < l.seatLimit && o.unseatedMembers.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={() => setAssigning(l)}>Assign seat</Button>
                )}
                {o.canAdminister && <Button size="sm" variant="ghost" onClick={() => setEditing(l)}>Edit</Button>}
              </div>
            </div>
            {l.seats.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {l.seats.map((s) => (
                  <li key={s.id} className="flex items-center justify-between py-1.5">
                    <span>{s.user.fullName} <span className="text-xs text-fg-subtle">since {day(s.assignedAt)}</span></span>
                    {o.canManageSeats && <Button size="sm" variant="ghost" onClick={() => release(s.id, s.user.fullName)}>Release</Button>}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
        {o.unseatedMembers.length > 0 && (
          <p className="text-xs text-fg-muted">Without a seat: {o.unseatedMembers.map((m) => m.name).join(", ")}. They use the platform&apos;s default device and session limits.</p>
        )}
      </CardBody>
      {assigning && <AssignSeatDialog o={o} licence={assigning} onClose={() => setAssigning(null)} />}
      {editing && <LicenceDialog orgId={o.organisation.id} licence={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </Card>
  );
}

function AssignSeatDialog({ o, licence, onClose }: { o: Overview; licence: Licence; onClose: () => void }) {
  const router = useRouter();
  const [userId, setUserId] = useState(o.unseatedMembers[0]?.id ?? "");
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/organisations/${o.organisation.id}/licences/${licence.id}/seats`, { method: "POST", body: { userId } });
      toast.success("Seat assigned");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(msg(err, "Could not assign the seat"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={`Assign a seat on ${licence.name}`} description={`${licence.seatLimit - licence.seats.length} seats free.`}>
        <form onSubmit={save} className="space-y-3">
          <Field label="Team member" htmlFor="seat-user">
            <Select id="seat-user" value={userId} onChange={(e) => setUserId(e.target.value)} required>
              {o.unseatedMembers.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
            </Select>
          </Field>
          <Button type="submit" loading={busy}>Assign seat</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function LicenceDialog({ orgId, licence, onClose }: { orgId: string; licence: Licence | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState(() => ({
    name: licence?.name ?? "Team licence",
    seatLimit: String(licence?.seatLimit ?? 5),
    devicesPerUser: String(licence?.devicesPerUser ?? 3),
    sessionsPerUser: String(licence?.sessionsPerUser ?? 5),
    validFrom: format(licence ? new Date(licence.validFrom) : new Date(), "yyyy-MM-dd"),
    validTo: format(licence ? new Date(licence.validTo) : new Date(Date.now() + 365 * 86_400_000), "yyyy-MM-dd"),
  }));
  const [busy, setBusy] = useState(false);

  async function send(body: Record<string, unknown>, done: string) {
    setBusy(true);
    try {
      await api(licence ? `/api/admin/licences/${licence.id}` : `/api/admin/organisations/${orgId}/licences`, { method: licence ? "PATCH" : "POST", body });
      toast.success(done);
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(msg(err, "Could not save the licence"));
    } finally {
      setBusy(false);
    }
  }

  const nums = { seatLimit: Number(f.seatLimit), devicesPerUser: Number(f.devicesPerUser), sessionsPerUser: Number(f.sessionsPerUser) };
  return (
    <Dialog open onOpenChange={(v) => !v && onClose()}>
      <DialogContent title={licence ? "Edit licence" : "New licence"}>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(licence ? { name: f.name, ...nums, validTo: f.validTo } : { name: f.name, ...nums, validFrom: f.validFrom, validTo: f.validTo }, "Licence saved");
          }}
        >
          <Field label="Name" htmlFor="lic-name"><Input id="lic-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={120} /></Field>
          <div className="grid grid-cols-3 gap-3">
            <Field label="Seats" htmlFor="lic-seats"><Input id="lic-seats" type="number" min={1} max={10000} value={f.seatLimit} onChange={(e) => setF({ ...f, seatLimit: e.target.value })} required /></Field>
            <Field label="Devices" htmlFor="lic-dev"><Input id="lic-dev" type="number" min={1} max={20} value={f.devicesPerUser} onChange={(e) => setF({ ...f, devicesPerUser: e.target.value })} required /></Field>
            <Field label="Sessions" htmlFor="lic-ses"><Input id="lic-ses" type="number" min={1} max={20} value={f.sessionsPerUser} onChange={(e) => setF({ ...f, sessionsPerUser: e.target.value })} required /></Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Starts" htmlFor="lic-from"><Input id="lic-from" type="date" value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} disabled={!!licence} required /></Field>
            <Field label="Ends" htmlFor="lic-to"><Input id="lic-to" type="date" value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} required /></Field>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" loading={busy}>Save licence</Button>
            {licence && licence.state !== "expired" && (
              <Button type="button" variant={licence.state === "suspended" ? "secondary" : "danger"} disabled={busy}
                onClick={() => send({ status: licence.state === "suspended" ? "active" : "suspended" }, licence.state === "suspended" ? "Licence reactivated" : "Licence suspended")}>
                {licence.state === "suspended" ? "Reactivate" : "Suspend"}
              </Button>
            )}
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------ ledger
function LedgerCard({ orgId }: { orgId: string }) {
  const [page, setPage] = useState(1);
  const [data, setData] = useState<Ledger | null>(null);
  const load = useCallback(() => api<Ledger>(`/api/organisations/${orgId}/billing/ledger?page=${page}`).then(setData).catch((e) => toast.error(msg(e, "Could not load the wallet history"))), [orgId, page]);
  useEffect(() => { load(); }, [load]);

  return (
    <Card>
      <CardHeader title="Wallet history" description="Every credit and debit, newest first. Entries are never edited or deleted." />
      <CardBody className="space-y-3">
        {!data ? null : data.rows.length === 0 ? <p className="text-sm text-fg-muted">No wallet activity yet.</p> : (
          <Table>
            <THead><tr><TH>Date</TH><TH>What</TH><TH className="text-right">Amount</TH><TH className="text-right">Balance</TH></tr></THead>
            <tbody>
              {data.rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap">{day(r.createdAt)}</TD>
                  <TD>
                    {REASON[r.reason] ?? r.reason}
                    {(r.note || r.paymentOrder?.providerPaymentRef || r.createdBy) && (
                      <span className="block text-xs text-fg-muted">
                        {[r.paymentOrder?.providerPaymentRef && `Ref ${r.paymentOrder.providerPaymentRef}`, r.note, r.createdBy && `by ${r.createdBy.fullName}`].filter(Boolean).join(" · ")}
                      </span>
                    )}
                  </TD>
                  <TD className={`text-right tabular-nums ${Number(r.amount) < 0 ? "text-danger-700" : "text-success-700"}`}>{Number(r.amount) > 0 ? "+" : "−"}{inr(Math.abs(Number(r.amount)))}</TD>
                  <TD className="text-right tabular-nums">{inr(r.balanceAfter)}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
        {data && data.total > data.pageSize && (
          <div className="flex items-center justify-between text-sm text-fg-muted">
            <span>Page {data.page} of {Math.ceil(data.total / data.pageSize)}</span>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</Button>
              <Button size="sm" variant="secondary" disabled={page * data.pageSize >= data.total} onClick={() => setPage(page + 1)}>Next</Button>
            </div>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
