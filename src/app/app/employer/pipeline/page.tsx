import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { z } from "zod";
import { Kanban } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { requireUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { workableApplicationsWhere, workableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { PipelineBoard } from "./pipeline-board";
import { JobPicker } from "./job-picker";
import { SuggestedCandidates } from "./match-panels";

export const metadata: Metadata = { title: "Pipeline" };

export default async function PipelinePage({ searchParams }: PageProps<"/app/employer/pipeline">) {
  const user = await requireUser();
  if (!hasPermission(user.role, "application:manage") && !hasPermission(user.role, "application:shortlist")) redirect("/app");
  const { job: jobParam } = await searchParams;

  const jobs = await db.jobRequirement.findMany({
    where: { AND: [workableJobsWhere(user), { status: { in: ["published", "paused", "closed", "expired"] } }] },
    orderBy: { publishedAt: "desc" },
    take: 200,
    select: { id: true, title: true, status: true, city: { select: { name: true } }, organisation: { select: { name: true } }, _count: { select: { applications: { where: workableApplicationsWhere(user) } } } },
  });
  // A job asked for by link must be one this user may work; never fall back silently to another job.
  const requested = typeof jobParam === "string" ? jobParam : undefined;
  if (requested && !jobs.some((j) => j.id === requested)) {
    const isId = z.string().uuid().safeParse(requested).success;
    const notOpen = isId
      ? await db.jobRequirement.findFirst({ where: { AND: [{ id: requested }, workableJobsWhere(user)] }, select: { title: true } })
      : null;
    if (!notOpen) {
      if (isId) await audit({ actor: user, action: "job.access_denied", entityType: "job_requirement", entityId: requested, outcome: "denied" });
      notFound();
    }
    return (
      <>
        <PageHeader title="Pipeline" />
        <Card><EmptyState icon={<Kanban />} title={`${notOpen.title} isn't open for applications yet`} description="Its pipeline appears here once the job is published." action={<Button size="sm" variant="secondary" asChild><Link href="/app/employer/pipeline">View other jobs</Link></Button>} /></Card>
      </>
    );
  }
  if (jobs.length === 0) {
    return (
      <>
        <PageHeader title="Pipeline" />
        <Card><EmptyState icon={<Kanban />} title="No jobs with applicants yet" description="Publish a job to start building your pipeline." action={hasPermission(user.role, "job:create") && <Button size="sm" asChild><Link href="/app/employer/jobs/new">Post a job</Link></Button>} /></Card>
      </>
    );
  }
  // Without an explicit choice, open the most recent job that has applicants.
  const selected = jobs.find((j) => j.id === jobParam) ?? jobs.find((j) => j._count.applications > 0) ?? jobs[0]!;

  // Roles that work across companies need the company name to tell same-titled jobs apart.
  const showOrg = user.role === "consultant" || user.role === "admin" || user.role === "super_admin";

  // Scoped through the policy: the job must be workable AND blocked candidates are excluded.
  const apps = await db.application.findMany({
    where: { AND: [workableApplicationsWhere(user), { jobRequirementId: selected.id }] },
    orderBy: { statusChangedAt: "desc" },
    take: 500,
    select: {
      id: true, status: true, appliedAt: true, statusChangedAt: true, source: true,
      candidateProfile: { select: { id: true, headline: true, totalExperienceMonths: true, city: { select: { name: true } }, user: { select: { fullName: true } } } },
    },
  });

  // Advisory match scores (AI-06), read only for applications this user may already work.
  const matches = new Map(
    (await db.candidateMatch.findMany({
      where: { jobRequirementId: selected.id, candidateProfileId: { in: apps.map((a) => a.candidateProfile.id) } },
      select: { candidateProfileId: true, score: true },
    })).map((m) => [m.candidateProfileId, m.score]),
  );
  const canSuggest = hasPermission(user.role, "candidate:search");

  return (
    <>
      <PageHeader
        title="Pipeline"
        description="Drag candidates between stages, or use each card's menu. Every move is recorded. Match scores are advisory."
        actions={<div className="flex items-center gap-2">{canSuggest && <SuggestedCandidates jobId={selected.id} jobTitle={selected.title} />}<JobPicker jobs={jobs.map((j) => ({ id: j.id, title: `${j.title} · ${showOrg ? `${j.organisation.name} · ` : ""}${j.city?.name ?? "Remote"}`, count: j._count.applications, status: j.status }))} selected={selected.id} /></div>}
      />
      <PipelineBoard
        key={selected.id}
        canManage={hasPermission(user.role, "application:manage")}
        canInterview={hasPermission(user.role, "interview:manage")}
        canOffer={hasPermission(user.role, "offer:manage")}
        jobTitle={selected.title}
        initial={apps.map((a) => ({
          id: a.id,
          profileId: a.candidateProfile.id,
          status: a.status,
          appliedAt: a.appliedAt.toISOString(),
          source: a.source,
          name: a.candidateProfile.user.fullName,
          headline: a.candidateProfile.headline,
          city: a.candidateProfile.city?.name ?? null,
          experienceMonths: a.candidateProfile.totalExperienceMonths,
          match: matches.get(a.candidateProfile.id) ?? null,
        }))}
      />
    </>
  );
}
