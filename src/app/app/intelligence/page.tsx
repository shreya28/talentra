import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { requireUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { workableApplicationsWhere, workableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { IntelligenceWorkspace } from "./workspace";

export const metadata: Metadata = { title: "AI Intelligence" };

/** Roles with at least one agent (the backend decides exactly which; this only avoids an empty page). */
const HAS_AGENTS = ["super_admin", "admin", "account_admin", "employer", "recruiter", "consultant", "candidate"];

export default async function IntelligencePage() {
  const user = await requireUser();
  if (!HAS_AGENTS.includes(user.role)) redirect("/app");

  // Pickers only list records this user may work; the agents check again on the server.
  const needsJobs = hasPermission(user.role, "application:manage") || hasPermission(user.role, "candidate:search");
  const jobs = needsJobs
    ? await db.jobRequirement.findMany({
        where: { AND: [workableJobsWhere(user), { status: "published" }] },
        orderBy: { publishedAt: "desc" },
        take: 200,
        select: { id: true, title: true, organisation: { select: { name: true } } },
      })
    : [];
  const applications = hasPermission(user.role, "interview:manage")
    ? await db.application.findMany({
        where: { AND: [workableApplicationsWhere(user), { status: { in: ["shortlisted", "interview", "offered"] } }] },
        orderBy: { statusChangedAt: "desc" },
        take: 100,
        select: { id: true, status: true, jobRequirement: { select: { title: true } }, candidateProfile: { select: { user: { select: { fullName: true } } } } },
      })
    : [];
  const showOrg = user.role === "consultant" || user.role === "admin" || user.role === "super_admin";

  return (
    <>
      <PageHeader
        title="AI Intelligence"
        description="Agents that work through your data step by step. You see every step as it happens, and nothing changes until you approve it."
      />
      <IntelligenceWorkspace
        jobs={jobs.map((j) => ({ id: j.id, label: showOrg ? `${j.title} · ${j.organisation.name}` : j.title }))}
        applications={applications.map((a) => ({ id: a.id, label: `${a.candidateProfile.user.fullName} · ${a.jobRequirement.title}` }))}
      />
    </>
  );
}
