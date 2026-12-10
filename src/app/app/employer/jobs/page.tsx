import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Briefcase, Plus } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requireUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { workableApplicationsWhere, workableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { cn, isPast } from "@/lib/utils";
import { JobStateMenu } from "./job-state-menu";

export const metadata: Metadata = { title: "Jobs" };

const STATUS_TONE = { draft: "neutral", published: "success", paused: "warning", closed: "neutral", expired: "danger" } as const;
const TABS = ["all", "published", "draft", "paused", "closed"] as const;

export default async function EmployerJobsPage({ searchParams }: PageProps<"/app/employer/jobs">) {
  const user = await requireUser();
  if (!["employer", "account_admin", "recruiter", "consultant", "admin", "super_admin"].includes(user.role)) redirect("/app");
  const { status: rawStatus } = await searchParams;
  const status = TABS.includes(rawStatus as (typeof TABS)[number]) && rawStatus !== "all" ? (rawStatus as Exclude<(typeof TABS)[number], "all">) : undefined;
  const canManage = hasPermission(user.role, "job:manage_org");
  const canAssign = hasPermission(user.role, "job:assign_recruiter");
  const scope = workableJobsWhere(user);

  const [jobs, counts] = await Promise.all([
    db.jobRequirement.findMany({
      where: { AND: [scope, status ? { status } : {}] },
      orderBy: { createdAt: "desc" },
      take: 100,
      select: {
        id: true, slug: true, title: true, status: true, publishedAt: true, expiresAt: true, isOpenToConsultants: true, positions: true,
        organisation: { select: { name: true } },
        city: { select: { name: true } },
        assignments: { select: { recruiter: { select: { fullName: true } } } },
        _count: { select: { applications: { where: workableApplicationsWhere(user) } } },
      },
    }),
    db.jobRequirement.groupBy({ by: ["status"], where: scope, _count: true }),
  ]);
  const countBy = Object.fromEntries(counts.map((c) => [c.status, c._count]));
  const total = counts.reduce((s, c) => s + c._count, 0);

  // Consultancies don't need the names of an employer's internal recruiters.
  const showRecruiters = user.role !== "consultant";
  // Admins and consultants see several companies; jobs are only ever posted into the poster's own organisation.
  const crossOrg = user.role === "consultant" || user.role === "admin" || user.role === "super_admin";
  const canPost = hasPermission(user.role, "job:create") && Boolean(user.organisationId);
  const title = user.role === "recruiter" ? "Assigned jobs" : user.role === "consultant" ? "Open requirements" : "Jobs";
  const description =
    user.role === "recruiter" ? "Only job requirements assigned to you in your company appear here." : user.role === "consultant" ? "Requirements employers have opened to consultants." : crossOrg ? "Every job requirement across all organisations." : "Every job requirement for your organisation.";

  return (
    <>
      <PageHeader
        title={title}
        description={description}
        actions={canPost && <Button asChild><Link href="/app/employer/jobs/new"><Plus /> Post a job</Link></Button>}
      />
      <div role="tablist" aria-label="Filter by status" className="mb-4 flex flex-wrap gap-1 border-b border-line">
        {TABS.map((t) => {
          const active = (status ?? "all") === t;
          const n = t === "all" ? total : (countBy[t] ?? 0);
          return (
            <Link
              key={t}
              role="tab"
              aria-selected={active}
              href={t === "all" ? "/app/employer/jobs" : `/app/employer/jobs?status=${t}`}
              className={cn("-mb-px border-b-2 px-3 py-2 text-[13px] font-medium capitalize", active ? "border-navy-900 text-fg" : "border-transparent text-fg-muted hover:text-fg")}
            >
              {t} <span className="ml-1 text-fg-subtle tabular">{n}</span>
            </Link>
          );
        })}
      </div>
      <Card>
        {jobs.length === 0 ? (
          <EmptyState
            icon={<Briefcase />}
            title={user.role === "recruiter" ? "No jobs assigned to you yet" : "No jobs here"}
            description={user.role === "recruiter" ? "Your employer assigns job requirements to recruiters. Ask your account admin." : "Post a job to start receiving applications."}
            action={canPost && <Button size="sm" asChild><Link href="/app/employer/jobs/new">Post a job</Link></Button>}
          />
        ) : (
          <Table>
            <THead><tr><TH>Job</TH><TH>Status</TH><TH className="text-right">Applicants</TH>{showRecruiters && <TH>Recruiters</TH>}<TH>Published</TH><TH>Expires</TH><TH className="w-0" /></tr></THead>
            <tbody>
              {jobs.map((j) => (
                <TR key={j.id}>
                  <TD>
                    <Link href={`/app/employer/pipeline?job=${j.id}`} className="font-medium text-fg hover:text-brand-700">{j.title}</Link>
                    <p className="text-xs text-fg-muted">
                      {user.role === "consultant" || user.role === "admin" || user.role === "super_admin" ? `${j.organisation.name} · ` : ""}{j.city?.name ?? "Remote"} · {j.positions} opening{j.positions > 1 ? "s" : ""}
                      {j.isOpenToConsultants && <Badge tone="brand" className="ml-1.5">Consultants</Badge>}
                    </p>
                  </TD>
                  <TD>{j.status === "published" && isPast(j.expiresAt) ? <Badge tone="danger" title="No longer shown to candidates">Expired</Badge> : <Badge tone={STATUS_TONE[j.status]} className="capitalize">{j.status}</Badge>}</TD>
                  <TD className="text-right tabular">{j._count.applications}</TD>
                  {showRecruiters && <TD className="text-[13px]">{j.assignments.map((a) => a.recruiter.fullName).join(", ") || "—"}</TD>}
                  <TD className="whitespace-nowrap">{j.publishedAt ? format(j.publishedAt, "d MMM yyyy") : "—"}</TD>
                  <TD className="whitespace-nowrap">{j.expiresAt ? format(j.expiresAt, "d MMM yyyy") : "—"}</TD>
                  <TD>{canManage && <JobStateMenu id={j.id} status={j.status} canAssign={canAssign} title={`${j.title}, ${crossOrg ? `${j.organisation.name}, ` : ""}${j.city?.name ?? "Remote"}`} />}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
