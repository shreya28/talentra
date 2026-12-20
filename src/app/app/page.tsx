import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, Briefcase, Send, Sparkles } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { KairiWelcome } from "@/components/kairi/kairi-welcome";
import { Badge, Card, CardBody, CardHeader, EmptyState, Progress } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { requireUser, type SessionUser } from "@/lib/auth/session";
import { workableApplicationsWhere, workableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { daysAgo, formatNumber } from "@/lib/utils";
import { STATUS_LABEL, STATUS_TONE } from "@/lib/applications/status";
import { publicJobsWhere } from "@/server/jobs";

export const metadata: Metadata = { title: "Overview" };

const plural = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;

function greeting(name: string) {
  const h = new Date().toLocaleString("en-IN", { hour: "numeric", hour12: false, timeZone: "Asia/Kolkata" });
  const hour = Number(h);
  const part = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  return `${part}, ${name.split(" ")[0]}`;
}

export default async function OverviewPage({ searchParams }: PageProps<"/app">) {
  const user = await requireUser();
  const { welcome } = await searchParams;
  if (user.role === "candidate") return <CandidateOverview user={user} welcome={welcome === "1"} />;
  if (["super_admin", "admin"].includes(user.role)) return <AdminOverview user={user} />;
  return <HiringOverview user={user} />;
}

async function CandidateOverview({ user, welcome }: { user: SessionUser; welcome: boolean }) {
  const profileId = user.candidateProfileId!;
  const [profile, counts, recent, recommended] = await Promise.all([
    db.candidateProfile.findUniqueOrThrow({ where: { id: profileId }, select: { completionScore: true, headline: true } }),
    db.application.groupBy({ by: ["status"], where: { candidateProfileId: profileId }, _count: true }),
    db.application.findMany({
      where: { candidateProfileId: profileId },
      orderBy: { statusChangedAt: "desc" },
      take: 5,
      select: { id: true, status: true, statusChangedAt: true, jobRequirement: { select: { title: true, organisation: { select: { name: true } }, city: { select: { name: true } } } } },
    }),
    db.jobRequirement.findMany({
      where: { AND: [publicJobsWhere(), { applications: { none: { candidateProfileId: profileId } } }] },
      orderBy: { publishedAt: "desc" },
      take: 4,
      select: { id: true, slug: true, title: true, organisation: { select: { name: true } }, workType: { select: { name: true } }, city: { select: { name: true } } },
    }),
  ]);
  const by = Object.fromEntries(counts.map((c) => [c.status, c._count]));
  const total = counts.reduce((s, c) => s + c._count, 0);
  const active = (by.applied ?? 0) + (by.shortlisted ?? 0) + (by.interview ?? 0) + (by.offered ?? 0);
  // Kairi's line, from the numbers on this page only.
  const kairi =
    (by.offered ?? 0) > 0
      ? { expression: "celebrating" as const, insight: `You have ${plural(by.offered!, "offer")} waiting. That's huge! Take a look under Applications.` }
      : (by.interview ?? 0) > 0
        ? { expression: "excited" as const, insight: `${plural(by.interview!, "application")} ${by.interview === 1 ? "is" : "are"} at the interview stage. Want some prep tips? Just ask me.` }
        : active > 0
          ? { expression: "happy" as const, insight: `${plural(active, "application")} ${active === 1 ? "is" : "are"} moving. You're doing better than you think, so let's keep the momentum going.` }
          : { expression: "excited" as const, insight: `No applications yet, and that's fine: every journey starts somewhere. ${recommended.length > 0 ? `There ${recommended.length === 1 ? "is a new role" : `are ${recommended.length} new roles`} below you haven't seen.` : "Let's find your first one."}` };
  const profileNudge = profile.completionScore < 80 ? ` Your profile is ${profile.completionScore}% complete; a fuller profile gets noticed more.` : "";

  return (
    <>
      <PageHeader kairi={false} title={greeting(user.fullName)} description={welcome ? "Your account is ready. Complete your profile so employers can find you." : "Here is where your job search stands today."} />
      <KairiWelcome title="Hello, future legend! ☀️" expression={kairi.expression} insight={kairi.insight + profileNudge} ask="What should I focus on in my job search this week?" />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Applications sent" value={formatNumber(total)} />
        <StatCard label="In progress" value={formatNumber(active)} hint="Applied, shortlisted, interviewing or offered" />
        <StatCard label="Interviews" value={formatNumber(by.interview ?? 0)} />
        <StatCard label="Offers" value={formatNumber(by.offered ?? 0)} />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader title="Recent applications" action={<Button variant="ghost" size="sm" asChild><Link href="/app/applications">View all <ArrowRight /></Link></Button>} />
          {recent.length === 0 ? (
            <EmptyState icon={<Send />} title="No applications yet" description="Find roles that match your skills and apply in a few clicks." action={<Button asChild size="sm"><Link href="/app/jobs">Find jobs</Link></Button>} />
          ) : (
            <ul className="divide-y divide-line">
              {recent.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-4 px-5 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">{a.jobRequirement.title}</p>
                    <p className="truncate text-xs text-fg-muted">{a.jobRequirement.organisation.name} · {a.jobRequirement.city?.name ?? "Remote"}</p>
                  </div>
                  <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card>
          <CardHeader title="Profile strength" description="Complete profiles get noticed more often." />
          <CardBody>
            <div className="flex items-baseline justify-between">
              <span className="font-display text-3xl font-semibold tabular">{profile.completionScore}%</span>
              <span className="text-xs text-fg-muted">{profile.completionScore >= 80 ? "Strong" : profile.completionScore >= 50 ? "Good" : "Needs work"}</span>
            </div>
            <Progress value={profile.completionScore} className="mt-3" label="Profile completion" />
            <Button variant="secondary" className="mt-5 w-full" asChild>
              <Link href="/app/profile"><Sparkles /> Improve profile</Link>
            </Button>
          </CardBody>
        </Card>
      </div>
      <Card className="mt-6">
        <CardHeader title="New roles you haven't applied to" action={<Button variant="ghost" size="sm" asChild><Link href="/app/jobs">Browse all <ArrowRight /></Link></Button>} />
        {recommended.length === 0 ? (
          <EmptyState icon={<Briefcase />} title="You're up to date" description="No new published roles right now. We'll notify you when matching jobs are posted." />
        ) : (
          <ul className="grid divide-y divide-line sm:grid-cols-2 sm:divide-y-0">
            {recommended.map((j) => (
              <li key={j.id} className="px-5 py-4 sm:border-b sm:border-line sm:odd:border-r">
                <Link href={`/app/jobs/${j.slug}`} className="group block">
                  <p className="text-sm font-medium group-hover:text-brand-700">{j.title}</p>
                  <p className="mt-0.5 text-xs text-fg-muted">{j.organisation.name} · {j.city?.name ?? "Remote"} · {j.workType.name}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

async function HiringOverview({ user }: { user: SessionUser }) {
  const jobWhere = workableJobsWhere(user);
  const appWhere = workableApplicationsWhere(user);
  const [openJobs, byStatus, recentApps, org] = await Promise.all([
    db.jobRequirement.count({ where: { AND: [jobWhere, publicJobsWhere()] } }),
    db.application.groupBy({ by: ["status"], where: appWhere, _count: true }),
    db.application.findMany({
      where: appWhere,
      orderBy: { appliedAt: "desc" },
      take: 6,
      select: {
        id: true, status: true, appliedAt: true,
        candidateProfile: { select: { headline: true, user: { select: { fullName: true } } } },
        jobRequirement: { select: { title: true, city: { select: { name: true } } } },
      },
    }),
    user.organisationId ? db.organisation.findUnique({ where: { id: user.organisationId }, select: { name: true } }) : null,
  ]);
  const by = Object.fromEntries(byStatus.map((c) => [c.status, c._count]));
  const total = byStatus.reduce((s, c) => s + c._count, 0);
  const scope = user.role === "recruiter" ? "Jobs assigned to you" : user.role === "consultant" ? "Requirements open to consultants" : org ? `Hiring at ${org.name}` : "Your organisation";

  return (
    <>
      <PageHeader kairi={false}
        title={greeting(user.fullName)}
        description={scope}
        actions={(user.role === "employer" || user.role === "account_admin") && <Button asChild><Link href="/app/employer/jobs/new">Post a job</Link></Button>}
      />
      <KairiWelcome
        title="Hello, talent scout! ☀️"
        expression={(by.applied ?? 0) > 0 ? "excited" : "happy"}
        insight={
          (by.applied ?? 0) > 0
            ? `${plural(by.applied!, "applicant")} ${by.applied === 1 ? "is" : "are"} waiting for a first look. The pipeline is the quickest way through them.`
            : openJobs === 0
              ? "No open jobs right now. When you're ready, post one and I'll cheer the applications in."
              : `${plural(openJobs, "open job")} and nothing new waiting for review. A calm day is a good day to polish a job description.`
        }
        ask="How can I review applicants fairly and quickly?"
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Open jobs" value={formatNumber(openJobs)} />
        <StatCard label="Total applicants" value={formatNumber(total)} />
        <StatCard label="In interview" value={formatNumber(by.interview ?? 0)} />
        <StatCard label="Hired" value={formatNumber(by.joined ?? 0)} />
      </div>
      <Card className="mt-6">
        <CardHeader title="Latest applicants" action={<Button variant="ghost" size="sm" asChild><Link href="/app/employer/pipeline">Open pipeline <ArrowRight /></Link></Button>} />
        {recentApps.length === 0 ? (
          <EmptyState icon={<Send />} title="No applicants yet" description="Applications to your jobs will appear here as they arrive." />
        ) : (
          <ul className="divide-y divide-line">
            {recentApps.map((a) => (
              <li key={a.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{a.candidateProfile.user.fullName}</p>
                  <p className="truncate text-xs text-fg-muted">{a.jobRequirement.title} · {a.jobRequirement.city?.name ?? "Remote"}</p>
                </div>
                <Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}

async function AdminOverview({ user }: { user: SessionUser }) {
  const since = daysAgo(30);
  const [users, newUsers, orgs, jobs, apps, deniedEvents] = await Promise.all([
    db.userAccount.count({ where: { deletedAt: null } }),
    db.userAccount.count({ where: { createdAt: { gte: since } } }),
    db.organisation.count({ where: { deletedAt: null } }),
    db.jobRequirement.count({ where: publicJobsWhere() }),
    db.application.count(),
    db.auditLog.count({ where: { outcome: "denied", createdAt: { gte: since } } }),
  ]);
  return (
    <>
      <PageHeader kairi={false} title={greeting(user.fullName)} description="Platform health across all organisations." />
      <KairiWelcome
        title="Hello, guardian of the platform! ☀️"
        expression={deniedEvents > 0 ? "curious" : "happy"}
        insight={`${plural(newUsers, "person", "people")} joined in the last 30 days${deniedEvents > 0 ? `, and the audit trail shows ${plural(deniedEvents, "denied access attempt")} worth a look` : ", and the audit trail shows no denied access attempts"}.`}
        ask="Explain how access control and auditing work in Talentra."
      />
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard label="Users" value={formatNumber(users)} hint={`${formatNumber(newUsers)} joined in the last 30 days`} />
        <StatCard label="Organisations" value={formatNumber(orgs)} />
        <StatCard label="Open jobs" value={formatNumber(jobs)} />
        <StatCard label="Applications" value={formatNumber(apps)} />
        <StatCard label="Denied access attempts" value={formatNumber(deniedEvents)} hint="Last 30 days, from the audit trail" />
      </div>
      <div className="mt-6 flex gap-2">
        <Button variant="secondary" asChild><Link href="/app/admin/users">Manage users</Link></Button>
        <Button variant="secondary" asChild><Link href="/app/admin/audit">Review audit trail</Link></Button>
      </div>
    </>
  );
}
