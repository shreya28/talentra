import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { Badge, Card, CardHeader, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requirePermission } from "@/lib/auth/session";
import { MODULES, formatBytes } from "@/lib/hackathon/catalog";
import { getLatency, getOverview, isConfigured, type TableInfo } from "@/server/hackathon-db";

export const metadata: Metadata = { title: "Hackathon database" };

const num = new Intl.NumberFormat("en-IN");

export default async function HackathonDbPage() {
  await requirePermission("analytics:platform");
  const header = (
    <PageHeader
      title="Hackathon database"
      description="The PostgreSQL design built for the database hackathon, read live and read-only. It is a separate database from the one this app runs on."
      breadcrumbs={[{ label: "Overview", href: "/app" }, { label: "Hackathon database" }]}
    />
  );
  if (!isConfigured()) {
    return (
      <>
        {header}
        <Card>
          <EmptyState title="Not connected" description="Set HACKATHON_DATABASE_URL to a read-only login (see db/schema/97_reader_role.sql) and restart the app." />
        </Card>
      </>
    );
  }

  const [overview, latency] = await Promise.all([getOverview(), getLatency()]);
  const byModule = new Map<string, TableInfo[]>();
  for (const t of overview.tables) byModule.set(t.module, [...(byModule.get(t.module) ?? []), t]);
  const modules = [...byModule.keys()].sort();
  const rlsTables = overview.tables.filter((t) => t.rls).length;
  const totalRows = overview.tables.reduce((s, t) => s + t.rows, 0);

  return (
    <>
      {header}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Tables" value={overview.tables.length} hint={`${modules.length} modules`} />
        <StatCard label="Database size" value={formatBytes(overview.databaseBytes)} hint={`about ${num.format(Math.round(totalRows / 1e6))} million rows`} />
        <StatCard label="Row-level security" value={rlsTables} hint={`tables, ${overview.policies} policies`} />
        <StatCard label="Constraints" value={num.format(overview.foreignKeys + overview.checks)} hint={`${overview.foreignKeys} foreign keys, ${overview.checks} checks`} />
      </div>

      {latency.rows.length > 0 && (
        <Card className="mb-6">
          <CardHeader
            title="Query benchmark"
            description={`Recorded by db/perf/bench.py${latency.measured ? ` on ${latency.measured}` : ""}: 30 runs per query on one laptop. p95 is the slowest 5 % of runs.`}
          />
          <Table>
            <THead><tr><TH>Query</TH><TH>What it does</TH><TH className="text-right">p50 ms</TH><TH className="text-right">p95 ms</TH><TH className="text-right">Target</TH><TH>Result</TH></tr></THead>
            <tbody>
              {latency.rows.map((r) => (
                <TR key={r.query}>
                  <TD className="whitespace-nowrap font-medium">{r.query}<span className="block text-2xs text-fg-subtle">{r.module} · {r.kind}</span></TD>
                  <TD className="text-[13px]">{r.description}</TD>
                  <TD className="text-right tabular">{r.p50}</TD>
                  <TD className="text-right tabular">{r.p95}</TD>
                  <TD className="text-right tabular">{r.target ?? "—"}</TD>
                  <TD>{r.met === null ? <span className="text-xs text-fg-subtle">no target</span> : <Badge tone={r.met ? "success" : "danger"}>{r.met ? "met" : "missed"}</Badge>}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </Card>
      )}

      <div className="space-y-6">
        {modules.map((m) => (
          <Card key={m}>
            <CardHeader title={`${m} ${MODULES[m] ?? ""}`.trim()} description={`${byModule.get(m)!.length} tables`} />
            <Table>
              <THead><tr><TH>Table</TH><TH>Purpose</TH><TH className="text-right">Rows (estimate)</TH><TH className="text-right">Size</TH><TH>Notes</TH></tr></THead>
              <tbody>
                {byModule.get(m)!.map((t) => (
                  <TR key={t.name}>
                    <TD className="whitespace-nowrap">
                      <Link href={`/app/admin/hackathon-db/${t.name}`} className="font-mono text-[13px] text-brand-700 hover:underline">{t.name}</Link>
                    </TD>
                    <TD className="min-w-64 text-[13px] text-fg-muted">{t.description}</TD>
                    <TD className="text-right tabular">{num.format(t.rows)}</TD>
                    <TD className="whitespace-nowrap text-right tabular">{formatBytes(t.bytes)}</TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        {t.rls && <Badge tone="brand">RLS</Badge>}
                        {t.partitioned && <Badge tone="info">partitioned</Badge>}
                        {t.tags.append_only === "true" && <Badge>append-only</Badge>}
                        {t.tags.delete === "soft" && <Badge>soft delete</Badge>}
                      </div>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </Card>
        ))}
      </div>
    </>
  );
}
