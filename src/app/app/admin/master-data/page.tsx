import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { Card } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { requirePermission } from "@/lib/auth/session";
import { cn } from "@/lib/utils";
import { listMasterData, MASTER_KINDS, stateOptions, type MasterKind } from "@/server/master-data";
import { MasterTable } from "./master-table";

export const metadata: Metadata = { title: "Reference data" };

const EXTRA_LABEL: Record<MasterKind, string | null> = { skill: "Category", city: "State", qualification: "Level", industry: null, job_role: "Family" };

export default async function MasterDataPage({ searchParams }: PageProps<"/app/admin/master-data">) {
  const user = await requirePermission("master_data:manage");
  const sp = await searchParams;
  const raw = typeof sp.kind === "string" ? sp.kind : "skill";
  const kind: MasterKind = raw in MASTER_KINDS ? (raw as MasterKind) : "skill";
  const q = typeof sp.q === "string" ? sp.q.slice(0, 100) : "";
  const [data, states] = await Promise.all([listMasterData(user, kind, q), kind === "city" ? stateOptions() : Promise.resolve([])]);
  return (
    <>
      <PageHeader title="Reference data" description="The lists people pick from across Talentra. Entries are switched off rather than deleted, so older records keep their meaning." />
      <nav aria-label="Lists" className="mb-4 flex flex-wrap gap-1.5">
        {(Object.keys(MASTER_KINDS) as MasterKind[]).map((k) => (
          <Link key={k} href={`/app/admin/master-data?kind=${k}`} aria-current={k === kind ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium ring-1 ring-line", k === kind ? "bg-navy-900 text-on-accent ring-navy-900" : "bg-surface hover:bg-ink-50")}>{MASTER_KINDS[k].label}</Link>
        ))}
      </nav>
      <div className="mb-4 grid grid-cols-2 gap-3 sm:w-96">
        <StatCard label="In use" value={data.active} />
        <StatCard label="Switched off" value={data.total - data.active} />
      </div>
      <Card className="mb-4 p-3">
        <form className="flex gap-2" role="search">
          <input type="hidden" name="kind" value={kind} />
          <Input name="q" defaultValue={q} placeholder={`Search ${MASTER_KINDS[kind].label.toLowerCase()}`} aria-label="Search" />
          <Button type="submit" size="sm" variant="secondary">Search</Button>
        </form>
      </Card>
      <MasterTable key={kind} kind={kind} label={MASTER_KINDS[kind].label} extraLabel={EXTRA_LABEL[kind]} rows={data.rows} states={states} capped={data.rows.length >= 300} />
    </>
  );
}
