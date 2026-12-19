import type { Metadata } from "next";
import { z } from "zod";
import { GraduationCap } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { publicJobsWhere } from "@/server/jobs";
import { listStudents } from "@/server/students";
import { StudentTable } from "./student-table";

export const metadata: Metadata = { title: "Students" };

const params = z.object({
  q: z.string().max(100).optional().catch(undefined),
  year: z.coerce.number().int().min(1990).max(2040).optional().catch(undefined),
  placement: z.enum(["placed", "active", "none"]).optional().catch(undefined),
});

export default async function StudentsPage({ searchParams }: PageProps<"/app/students">) {
  const user = await requirePermission("institution:manage_students");
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, (Array.isArray(v) ? v[0] : v) || undefined]));
  const p = params.parse(raw);
  const [data, jobs] = await Promise.all([
    listStudents(user, p),
    db.jobRequirement.findMany({ where: publicJobsWhere(), orderBy: { publishedAt: "desc" }, take: 200, select: { id: true, title: true, organisation: { select: { name: true } } } }),
  ]);
  const rate = data.stats.total ? Math.round((data.stats.placed / data.stats.total) * 100) : 0;
  return (
    <>
      <PageHeader title="Students" description="Students who linked their profile to your placement cell. Recommend jobs to them, and follow their applications." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Students" value={data.stats.total} />
        <StatCard label="Applying" value={data.stats.withApps} hint="have at least one application" />
        <StatCard label="Placed" value={data.stats.placed} hint="joined a company" />
        <StatCard label="Placement rate" value={`${rate}%`} />
      </div>
      <Card className="mb-4 p-4">
        <form className="grid gap-3 sm:grid-cols-4" role="search">
          <Field label="Search" htmlFor="s-q" className="sm:col-span-2"><Input id="s-q" name="q" defaultValue={p.q} placeholder="Name or enrolment number" /></Field>
          <Field label="Graduating" htmlFor="s-y"><Select id="s-y" name="year" defaultValue={p.year ?? ""}><option value="">Any year</option>{data.years.map((y) => <option key={y} value={y}>{y}</option>)}</Select></Field>
          <div className="flex items-end gap-2">
            <Field label="Placement" htmlFor="s-p" className="flex-1"><Select id="s-p" name="placement" defaultValue={p.placement ?? ""}><option value="">All</option><option value="placed">Placed</option><option value="active">Applying</option><option value="none">No applications</option></Select></Field>
            <Button type="submit" size="sm">Filter</Button>
          </div>
        </form>
      </Card>
      {data.rows.length === 0 ? (
        <Card><EmptyState icon={<GraduationCap />} title="No students found" description="Students appear here once they link their profile to your institution from My profile." /></Card>
      ) : (
        <StudentTable rows={data.rows} jobs={jobs.map((j) => ({ id: j.id, title: `${j.title} · ${j.organisation.name}` }))} />
      )}
    </>
  );
}
