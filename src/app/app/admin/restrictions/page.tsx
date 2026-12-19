import type { Metadata } from "next";
import Link from "next/link";
import { Ban } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requirePermission } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { cn } from "@/lib/utils";
import { listRestrictions } from "@/server/restrictions";
import { LiftRestriction, NewRestriction } from "./restriction-actions";

export const metadata: Metadata = { title: "Restrictions" };

const when = (d: Date) => d.toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });

export default async function RestrictionsPage({ searchParams }: PageProps<"/app/admin/restrictions">) {
  const user = await requirePermission("restriction:manage");
  const view = (await searchParams).view === "lifted" ? "lifted" : "open";
  const data = await listRestrictions(user, view);
  return (
    <>
      <PageHeader
        title="Restrictions"
        description="Restricting a person suspends their account and signs them out. Restricting an organisation hides its jobs from the job board. Every change is in the audit trail."
        actions={<NewRestriction />}
      />
      <div className="mb-4 grid grid-cols-2 gap-3 sm:w-96">
        <StatCard label="In force" value={data.open} />
        <StatCard label="Lifted" value={data.lifted} />
      </div>
      <nav className="mb-3 flex gap-1.5" aria-label="Views">
        {(["open", "lifted"] as const).map((v) => (
          <Link key={v} href={`/app/admin/restrictions?view=${v}`} aria-current={v === view ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium ring-1 ring-line", v === view ? "bg-navy-900 text-on-accent ring-navy-900" : "bg-surface hover:bg-ink-50")}>{v === "open" ? "In force" : "Lifted"}</Link>
        ))}
      </nav>
      <Card>
        {data.rows.length === 0 ? (
          <EmptyState icon={<Ban />} title={view === "open" ? "No restrictions in force" : "Nothing lifted yet"} description={view === "open" ? "Accounts and organisations you restrict appear here." : undefined} />
        ) : (
          <Table>
            <THead><tr><TH>Restricted</TH><TH>Reason</TH><TH>By</TH><TH>{view === "open" ? "Since" : "Lifted"}</TH><TH /></tr></THead>
            <tbody>
              {data.rows.map((r) => (
                <TR key={r.id}>
                  <TD>
                    {r.targetUser ? (
                      <><span className="font-medium">{r.targetUser.fullName}</span> <Badge>{ROLE_LABELS[r.targetUser.role.code as Role] ?? r.targetUser.role.code}</Badge><span className="block text-xs text-fg-muted">{r.targetUser.email}</span></>
                    ) : r.targetOrganisation ? (
                      <><span className="font-medium">{r.targetOrganisation.name}</span> <Badge tone="navy">Organisation</Badge></>
                    ) : "—"}
                  </TD>
                  <TD className="max-w-80 text-[13px]">{r.reason}</TD>
                  <TD className="text-[13px]">{r.imposedBy.fullName}</TD>
                  <TD className="whitespace-nowrap text-[13px] text-fg-muted">{when(r.liftedAt ?? r.imposedAt)}</TD>
                  <TD className="text-right">{!r.liftedAt && <LiftRestriction id={r.id} name={r.targetUser?.fullName ?? r.targetOrganisation?.name ?? "this restriction"} />}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
