import type { Metadata } from "next";
import Link from "next/link";
import { format } from "date-fns";
import { Building2 } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requirePermission } from "@/lib/auth/session";
import { listOrganisations } from "@/server/organisations";
import { cn } from "@/lib/utils";
import { VerificationDecision } from "./verification-decision";

export const metadata: Metadata = { title: "Organisations" };

const TABS = [
  { key: "pending", label: "Awaiting verification" },
  { key: "all", label: "All" },
  { key: "verified", label: "Verified" },
  { key: "unverified", label: "Not verified" },
  { key: "rejected", label: "Rejected" },
] as const;
const TONE = { unverified: "neutral", pending: "warning", verified: "success", rejected: "danger" } as const;
const TYPES = ["employer", "client", "consultancy", "institution"] as const;

export default async function AdminOrganisationsPage({ searchParams }: PageProps<"/app/admin/organisations">) {
  const user = await requirePermission("organisation:manage_all");
  const sp = await searchParams;
  const tab = TABS.find((t) => t.key === sp.v)?.key ?? "pending";
  const type = TYPES.find((t) => t === sp.type);
  const search = typeof sp.q === "string" ? sp.q.slice(0, 100) : undefined;
  const page = Math.max(1, Math.min(10_000, Number(sp.page) || 1));
  const data = await listOrganisations(user, { search, type, verification: tab === "all" ? undefined : tab, page });
  const qs = (p: Record<string, string | number | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ v: tab, type, q: search, ...p })) if (v !== undefined && v !== "") u.set(k, String(v));
    return `/app/admin/organisations?${u}`;
  };

  return (
    <>
      <PageHeader title="Organisations" description="Companies, consultancies and institutions on the platform. Verification decisions are made by a person and audited." />
      <div role="tablist" aria-label="Filter by verification" className="mb-4 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => (
          <Link key={t.key} role="tab" aria-selected={tab === t.key} href={qs({ v: t.key, page: undefined })}
            className={cn("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium", tab === t.key ? "border-navy-900 text-fg" : "border-transparent text-fg-muted hover:text-fg")}>
            {t.label}
          </Link>
        ))}
      </div>
      <form className="mb-4 flex flex-wrap gap-2" action="/app/admin/organisations">
        <input type="hidden" name="v" value={tab} />
        <input name="q" defaultValue={search} placeholder="Search by name" aria-label="Search by name" className="h-9 w-64 rounded-md border border-line-strong bg-surface px-3 text-sm" />
        <select name="type" defaultValue={type ?? ""} aria-label="Type" className="h-9 rounded-md border border-line-strong bg-surface px-2 text-sm">
          <option value="">All types</option>
          {TYPES.map((t) => <option key={t} value={t} className="capitalize">{t}</option>)}
        </select>
        <Button type="submit" variant="secondary" size="sm">Filter</Button>
      </form>
      <Card>
        {data.rows.length === 0 ? (
          <EmptyState icon={<Building2 />} title="No organisations match" />
        ) : (
          <Table>
            <THead><tr><TH>Organisation</TH><TH>Type</TH><TH>Legal identity</TH><TH>Verification</TH><TH className="text-right">Members</TH><TH className="text-right">Jobs</TH><TH>Joined</TH><TH className="w-0" /></tr></THead>
            <tbody>
              {data.rows.map((o) => (
                <TR key={o.id}>
                  <TD><Link href={`/app/admin/organisations/${o.id}`} className="font-medium text-fg hover:text-brand-700">{o.name}</Link>{o.status !== "active" && <Badge tone="danger" className="ml-2 capitalize">{o.status}</Badge>}</TD>
                  <TD className="capitalize">{o.type}</TD>
                  <TD className="text-[13px]">
                    {o.legalName ?? <span className="text-fg-subtle">No legal name</span>}
                    <span className="block font-mono text-xs text-fg-muted">{[o.taxIdentifier && `GSTIN ${o.taxIdentifier}`, o.registrationNumber && `CIN ${o.registrationNumber}`].filter(Boolean).join(" · ") || "No identifiers"}</span>
                  </TD>
                  <TD><Badge tone={TONE[o.verificationStatus]} className="capitalize">{o.verificationStatus}</Badge></TD>
                  <TD className="text-right tabular-nums">{o._count.members}</TD>
                  <TD className="text-right tabular-nums">{o._count.jobs}</TD>
                  <TD className="whitespace-nowrap">{format(o.createdAt, "d MMM yyyy")}</TD>
                  <TD>{o.verificationStatus === "pending" && <VerificationDecision id={o.id} name={o.name} />}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      <div className="mt-3 flex items-center justify-between text-sm text-fg-muted">
        <span>{data.total} organisation{data.total === 1 ? "" : "s"}</span>
        <div className="flex gap-2">
          {page > 1 && <Button size="sm" variant="secondary" asChild><Link href={qs({ page: page - 1 })}>Previous</Link></Button>}
          {page * data.pageSize < data.total && <Button size="sm" variant="secondary" asChild><Link href={qs({ page: page + 1 })}>Next</Link></Button>}
        </div>
      </div>
    </>
  );
}
