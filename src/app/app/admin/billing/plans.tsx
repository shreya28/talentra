"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { FEATURES } from "@/lib/validation/billing";
import type { listPlans } from "@/server/billing";

type Plan = Awaited<ReturnType<typeof listPlans>>[number];
const LABEL: Record<string, string> = { seats: "Seats", job_posts: "Job posts", profile_downloads: "Profile downloads", outreach_messages: "Outreach messages" };
const inr = (v: string | null) => (v == null ? "—" : `₹${Number(v).toLocaleString("en-IN", { minimumFractionDigits: 2 })}`);

export function PlansWorkspace({ plans }: { plans: Plan[] }) {
  const [editing, setEditing] = useState<Plan | "new" | null>(null);
  return (
    <>
      <div className="mb-4 flex justify-end"><Button onClick={() => setEditing("new")}><Plus /> New plan</Button></div>
      <Card>
        <Table>
          <THead><tr><TH>Plan</TH><TH>For</TH><TH className="text-right">Price</TH><TH>Includes</TH><TH className="text-right">Current subscriptions</TH><TH className="w-0" /></tr></THead>
          <tbody>
            {plans.map((p) => (
              <TR key={p.id}>
                <TD><span className="font-medium text-fg">{p.name}</span>{!p.isActive && <Badge tone="neutral" className="ml-2">Retired</Badge>}<span className="block font-mono text-xs text-fg-subtle">{p.code}</span></TD>
                <TD className="capitalize">{p.audience}</TD>
                <TD className="whitespace-nowrap text-right tabular-nums">{inr(p.price)} <span className="text-xs text-fg-muted">{p.interval}</span></TD>
                <TD className="text-[13px]">{p.entitlements.map((e) => `${LABEL[e.feature] ?? e.feature}: ${e.quantity === -1 ? "unlimited" : e.quantity.toLocaleString("en-IN")}`).join(" · ") || "—"}</TD>
                <TD className="text-right tabular-nums">{p._count.subscriptions}</TD>
                <TD><Button size="sm" variant="ghost" onClick={() => setEditing(p)}>Edit</Button></TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>
      {editing && <PlanDialog plan={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
    </>
  );
}

function PlanDialog({ plan, onClose }: { plan: Plan | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    code: plan?.code ?? "", name: plan?.name ?? "", audience: plan?.audience ?? "employer", interval: plan?.interval ?? "monthly",
    price: plan?.price ?? "", isActive: plan?.isActive ?? true,
  });
  const [ent, setEnt] = useState<Record<string, string>>(Object.fromEntries(FEATURES.map((k) => [k, String(plan?.entitlements.find((e) => e.feature === k)?.quantity ?? "")])));
  const [busy, setBusy] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const entitlements = Object.entries(ent).filter(([, v]) => v.trim() !== "").map(([feature, v]) => ({ feature, quantity: Number(v) }));
    setBusy(true);
    try {
      if (plan) await api(`/api/admin/plans/${plan.id}`, { method: "PATCH", body: { name: f.name, price: f.price, isActive: f.isActive, entitlements } });
      else await api("/api/admin/plans", { method: "POST", body: { code: f.code, name: f.name, audience: f.audience, interval: f.interval, price: f.price, entitlements } });
      toast.success("Plan saved");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not save the plan");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={plan ? `Edit ${plan.name}` : "New plan"} description={plan && plan._count.subscriptions ? `${plan._count.subscriptions} current subscriptions keep their terms until their period ends.` : undefined}>
        <form onSubmit={save} className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Code" htmlFor="p-code"><Input id="p-code" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} disabled={!!plan} required pattern="[a-z0-9_]{3,40}" /></Field>
            <Field label="Name" htmlFor="p-name"><Input id="p-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} required minLength={2} maxLength={100} /></Field>
            <Field label="For" htmlFor="p-aud">
              <Select id="p-aud" value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })} disabled={!!plan}>
                <option value="employer">Employers</option><option value="consultant">Consultancies</option><option value="candidate">Candidates</option>
              </Select>
            </Field>
            <Field label="Billed" htmlFor="p-int">
              <Select id="p-int" value={f.interval} onChange={(e) => setF({ ...f, interval: e.target.value as typeof f.interval })} disabled={!!plan}>
                <option value="monthly">Monthly</option><option value="quarterly">Quarterly</option><option value="yearly">Yearly</option>
              </Select>
            </Field>
            <Field label="Price (₹)" htmlFor="p-price"><Input id="p-price" inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value })} required /></Field>
            {plan && (
              <Field label="Status" htmlFor="p-active">
                <Select id="p-active" value={f.isActive ? "1" : "0"} onChange={(e) => setF({ ...f, isActive: e.target.value === "1" })}>
                  <option value="1">Offered</option><option value="0">Retired</option>
                </Select>
              </Field>
            )}
          </div>
          <fieldset className="grid grid-cols-2 gap-3">
            <legend className="mb-1 text-sm font-medium text-fg">Includes (blank = not included, -1 = unlimited)</legend>
            {FEATURES.map((k) => (
              <Field key={k} label={LABEL[k]} htmlFor={`p-${k}`}><Input id={`p-${k}`} type="number" min={-1} value={ent[k]} onChange={(e) => setEnt({ ...ent, [k]: e.target.value })} /></Field>
            ))}
          </fieldset>
          <Button type="submit" loading={busy}>Save plan</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
