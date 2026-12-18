import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { Badge, Card, CardHeader, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requirePermission } from "@/lib/auth/session";
import { MODULES, displayValue, formatBytes, isPlausibleTableName } from "@/lib/hackathon/catalog";
import { getTable, isConfigured } from "@/server/hackathon-db";

export async function generateMetadata({ params }: PageProps<"/app/admin/hackathon-db/[table]">): Promise<Metadata> {
  const { table } = await params;
  return { title: isPlausibleTableName(table) ? `${table} · Hackathon database` : "Hackathon database" };
}

const num = new Intl.NumberFormat("en-IN");
const CLASS_TONE = { public: "success", internal: "neutral", personal: "warning", sensitive: "danger", confidential: "danger" } as const;

export default async function HackathonTablePage({ params }: PageProps<"/app/admin/hackathon-db/[table]">) {
  await requirePermission("analytics:platform");
  if (!isConfigured()) notFound();
  const { table: name } = await params;
  const detail = await getTable(name);
  if (!detail) notFound();
  const { table, columns, sample, sampleError } = detail;
  const shown = columns.filter((c) => !c.hidden);
  const hiddenCount = columns.length - shown.length;

  return (
    <>
      <PageHeader
        title={table.name}
        description={table.description}
        breadcrumbs={[{ label: "Overview", href: "/app" }, { label: "Hackathon database", href: "/app/admin/hackathon-db" }, { label: table.name }]}
      />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Module" value={table.module} hint={MODULES[table.module]} />
        <StatCard label="Rows (estimate)" value={num.format(table.rows)} hint={table.partitioned ? "across all partitions" : undefined} />
        <StatCard label="Size" value={formatBytes(table.bytes)} hint="table and indexes" />
        <StatCard label="Columns" value={columns.length} hint={hiddenCount ? `${hiddenCount} classified, hidden below` : "none classified"} />
      </div>

      <Card className="mb-6">
        <CardHeader title="Columns" description="From the data dictionary written into the schema's comments." />
        <Table>
          <THead><tr><TH>Column</TH><TH>Type</TH><TH>Meaning</TH><TH>Class</TH></tr></THead>
          <tbody>
            {columns.map((c) => (
              <TR key={c.name}>
                <TD className="whitespace-nowrap align-top">
                  <span className="font-mono text-[13px]">{c.name}</span>
                  {c.notNull && <span className="block text-2xs text-fg-subtle">required</span>}
                </TD>
                <TD className="whitespace-nowrap align-top font-mono text-xs text-fg-muted">
                  {c.type}
                  {c.references && (
                    <Link href={`/app/admin/hackathon-db/${c.references}`} className="block text-brand-700 hover:underline">→ {c.references}</Link>
                  )}
                </TD>
                <TD className="min-w-64 align-top text-[13px] text-fg-muted">{c.description || "—"}</TD>
                <TD className="align-top">
                  <div className="flex flex-wrap gap-1">
                    {c.tags.class && <Badge tone={CLASS_TONE[c.tags.class as keyof typeof CLASS_TONE] ?? "neutral"}>{c.tags.class}</Badge>}
                    {c.hidden && <Badge tone="navy">hidden</Badge>}
                  </div>
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card>
        <CardHeader
          title="Sample rows"
          description="The first 10 rows, as an administrator would see them under row-level security. Personal, sensitive and confidential columns are not read from the database at all."
        />
        {sampleError ? (
          <EmptyState title="No sample" description={sampleError} />
        ) : sample.length === 0 ? (
          <EmptyState title="No rows" description="The table is empty, or no row is visible to an administrator." />
        ) : (
          <Table>
            <THead><tr>{columns.map((c) => <TH key={c.name} className="whitespace-nowrap font-mono text-xs">{c.name}</TH>)}</tr></THead>
            <tbody>
              {sample.map((row, i) => (
                <TR key={i}>
                  {columns.map((c) => (
                    <TD key={c.name} className={c.hidden ? "whitespace-nowrap text-xs italic text-fg-subtle" : "max-w-xs truncate font-mono text-xs"}>
                      {displayValue(row[c.name], c.hidden, c.tags.mask)}
                    </TD>
                  ))}
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
