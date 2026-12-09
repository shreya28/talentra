import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { format } from "date-fns";
import { BadgeCheck, Briefcase, Building2, CalendarClock, IndianRupee, MapPin, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { experienceRange, salaryRange } from "@/components/jobs/job-card";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { STATUS_LABEL, STATUS_TONE } from "@/lib/applications/status";
import { publicJobsWhere } from "@/server/jobs";
import { ApplyPanel } from "./apply-panel";

export async function generateMetadata({ params }: PageProps<"/app/jobs/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const job = await db.jobRequirement.findFirst({ where: { slug }, select: { title: true } });
  return { title: job?.title ?? "Job" };
}

export default async function JobDetailPage({ params }: PageProps<"/app/jobs/[slug]">) {
  const user = await requirePermission("job:read_published");
  const { slug } = await params;
  const job = await db.jobRequirement.findFirst({
    where: { AND: [{ slug }, publicJobsWhere()] },
    include: {
      organisation: { select: { name: true, description: true, verificationStatus: true, sizeBand: true, industry: { select: { name: true } } } },
      city: { select: { name: true } },
      workType: { select: { name: true } },
      employmentType: { select: { name: true } },
      jobRole: { select: { name: true } },
      skills: { include: { skill: { select: { name: true } } } },
      qualifications: { include: { qualification: { select: { name: true } } } },
      questions: { orderBy: { sortOrder: "asc" }, select: { id: true, prompt: true, type: true, options: true, isRequired: true } },
    },
  });
  if (!job) notFound();

  const cp = user.candidateProfileId;
  const [existing, bookmark, resumes] = cp
    ? await Promise.all([
        db.application.findUnique({ where: { jobRequirementId_candidateProfileId: { jobRequirementId: job.id, candidateProfileId: cp } }, select: { status: true, appliedAt: true } }),
        db.jobBookmark.findUnique({ where: { candidateProfileId_jobRequirementId: { candidateProfileId: cp, jobRequirementId: job.id } } }),
        db.resume.findMany({ where: { candidateProfileId: cp, deletedAt: null }, orderBy: [{ isPrimary: "desc" }, { version: "desc" }], select: { id: true, label: true, version: true, isPrimary: true } }),
      ])
    : [null, null, []];

  const facts = [
    { icon: MapPin, label: "Location", value: job.city?.name ?? "Remote" },
    { icon: Building2, label: "Work type", value: job.workType.name },
    { icon: Briefcase, label: "Experience", value: experienceRange(job.experienceMinMonths, job.experienceMaxMonths) },
    { icon: IndianRupee, label: "Salary", value: salaryRange(job) },
    { icon: Users, label: "Openings", value: String(job.positions) },
    { icon: CalendarClock, label: "Apply by", value: job.expiresAt ? format(job.expiresAt, "d MMM yyyy") : "Open" },
  ];

  return (
    <>
      <PageHeader
        title={job.title}
        breadcrumbs={[{ label: "Find jobs", href: "/app/jobs" }, { label: job.title }]}
        description={
          <span className="flex flex-wrap items-center gap-1.5">
            {job.organisation.name}
            {job.organisation.verificationStatus === "verified" && <BadgeCheck className="size-4 text-brand-600" aria-label="Verified employer" />}
            <span aria-hidden>·</span> {job.employmentType.name}
          </span>
        }
      />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <dl className="grid grid-cols-2 divide-line sm:grid-cols-3">
              {facts.map((f) => (
                <div key={f.label} className="border-b border-line px-5 py-3.5 [&:nth-last-child(-n+3)]:sm:border-b-0">
                  <dt className="flex items-center gap-1.5 text-xs text-fg-muted"><f.icon className="size-3.5" /> {f.label}</dt>
                  <dd className="mt-1 text-sm font-medium tabular">{f.value}</dd>
                </div>
              ))}
            </dl>
          </Card>
          <Card>
            <CardHeader title="About the role" />
            <CardBody className="space-y-4 text-sm leading-relaxed text-ink-700">
              <p className="whitespace-pre-line">{job.description}</p>
              {job.responsibilities && (
                <div>
                  <h4 className="mb-1.5 text-sm font-semibold text-fg">Responsibilities</h4>
                  <p className="whitespace-pre-line">{job.responsibilities}</p>
                </div>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Skills & qualifications" />
            <CardBody className="space-y-4">
              <div className="flex flex-wrap gap-1.5">
                {job.skills.map((s) => (
                  <Badge key={s.skillId} tone={s.isMandatory ? "brand" : "neutral"}>{s.skill.name}{s.isMandatory ? "" : " · nice to have"}</Badge>
                ))}
              </div>
              {job.qualifications.length > 0 && (
                <p className="text-sm text-ink-700">Qualification: {job.qualifications.map((q) => q.qualification.name).join(", ")}</p>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title={`About ${job.organisation.name}`} description={[job.organisation.industry?.name, job.organisation.sizeBand && `${job.organisation.sizeBand.replace("_", "–").replace("plus", "+")} employees`].filter(Boolean).join(" · ")} />
            <CardBody className="text-sm leading-relaxed text-ink-700">{job.organisation.description ?? "No company description yet."}</CardBody>
          </Card>
        </div>
        <aside className="lg:sticky lg:top-20 lg:h-fit">
          {existing ? (
            <Card>
              <CardBody>
                <p className="text-sm font-semibold">You applied on {format(existing.appliedAt, "d MMM yyyy")}</p>
                <p className="mt-2 flex items-center gap-2 text-[13px] text-fg-muted">Current status <Badge tone={STATUS_TONE[existing.status]}>{STATUS_LABEL[existing.status]}</Badge></p>
              </CardBody>
            </Card>
          ) : (
            <ApplyPanel
              jobId={job.id}
              canApply={user.role === "candidate"}
              saved={!!bookmark}
              resumes={resumes}
              questions={job.questions.map((q) => ({ ...q, options: Array.isArray(q.options) ? (q.options as string[]) : null }))}
            />
          )}
        </aside>
      </div>
    </>
  );
}
