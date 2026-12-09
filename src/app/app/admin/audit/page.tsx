import type { Metadata } from "next";
import Link from "next/link";
import { format } from "date-fns";
import type { Prisma } from "@/generated/prisma/client";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { ROLE_LABELS, type Role } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export const metadata: Metadata = { title: "Audit trail" };
const PAGE = 50;
const OUTCOME_TONE = { success: "success", denied: "danger", failure: "warning" } as const;

export default async function AuditPage({ searchParams }: PageProps<"/app/admin/audit">) {
  await requirePermission("audit:read");
  const sp = await searchParams;
  const outcome = typeof sp.outcome === "string" && sp.outcome in OUTCOME_TONE ? (sp.outcome as keyof typeof OUTCOME_TONE) : undefined;
  const cursor = typeof sp.cursor === "string" && /^[0-9a-f-]{36}$/i.test(sp.cursor) ? sp.cursor : undefined;

  const where: Prisma.AuditLogWhereInput = outcome ? { outcome } : {};
  // Keyset pagination (id is UUIDv7, time-ordered) — stays fast on a very large table.
  const rows = await db.auditLog.findMany({
    where: { ...where, ...(cursor ? { id: { lt: cursor } } : {}) },
    orderBy: { id: "desc" },
    take: PAGE + 1,
    select: { id: true, action: true, entityType: true, entityId: true, outcome: true, actorRole: true, ipAddress: true, createdAt: true, metadata: true, actor: { select: { fullName: true } } },
  });
  const hasMore = rows.length > PAGE;
  const items = hasMore ? rows.slice(0, PAGE) : rows;
  const qs = (extra: Record<string, string | undefined>) => `/app/admin/audit?${new URLSearchParams(Object.entries({ outcome, ...extra }).filter(([, v]) => v) as [string, string][])}`;

  return (
    <>
      <PageHeader title="Audit trail" description="Append-only record of sensitive actions. Entries can't be edited or deleted." breadcrumbs={[{ label: "Overview", href: "/app" }, { label: "Audit trail" }]} />
      <div className="mb-4 flex gap-1">
        {[undefined, "success", "denied", "failure"].map((o) => (
          <Button key={o ?? "all"} size="sm" variant={outcome === o ? "primary" : "secondary"} asChild>
            <Link href={o ? `/app/admin/audit?outcome=${o}` : "/app/admin/audit"} className="capitalize">{o ?? "All"}</Link>
          </Button>
        ))}
      </div>
      <Card>
        {items.length === 0 ? (
          <EmptyState title="No audit entries" />
        ) : (
          <Table>
            <THead><tr><TH>When (IST)</TH><TH>Actor</TH><TH>Action</TH><TH>Target</TH><TH>Outcome</TH><TH>Details</TH></tr></THead>
            <tbody>
              {items.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap tabular text-[13px]">{format(r.createdAt, "d MMM yyyy, HH:mm:ss")}</TD>
                  <TD className="text-[13px]">{r.actor?.fullName ?? "System"}{r.actorRole && <span className="block text-xs text-fg-muted">{ROLE_LABELS[r.actorRole as Role]}</span>}</TD>
                  <TD><code className="rounded-xs bg-ink-100 px-1.5 py-0.5 text-xs">{r.action}</code></TD>
                  <TD className="text-[13px]">{r.entityType}{r.entityId && <span className="block font-mono text-2xs text-fg-subtle" title={r.entityId}>…{r.entityId.slice(-12)}</span>}</TD>
                  <TD><Badge tone={OUTCOME_TONE[r.outcome]} className="capitalize">{r.outcome}</Badge></TD>
                  <TD className="max-w-xs truncate font-mono text-2xs text-fg-muted" title={r.metadata ? JSON.stringify(r.metadata) : undefined}>{r.metadata ? JSON.stringify(r.metadata) : "—"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {hasMore && (
        <div className="mt-4 flex justify-end">
          <Button variant="secondary" size="sm" asChild><Link href={qs({ cursor: items.at(-1)!.id })}>Older entries</Link></Button>
        </div>
      )}
    </>
  );
}
