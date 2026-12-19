import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { z } from "zod";
import { format } from "date-fns";
import { Briefcase, GraduationCap, Lock, Mail, MapPin, Phone } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { requireUser } from "@/lib/auth/session";
import { ApiError } from "@/lib/api/errors";
import { experienceLabel } from "@/lib/utils";
import { viewCandidate } from "@/server/candidates";
import { latestResults } from "@/server/assessments";
import { DownloadProfile } from "./download-profile";

export const metadata: Metadata = { title: "Candidate" };

const span = (start: Date | null, end: Date | null, current: boolean) =>
  `${start ? format(start, "MMM yyyy") : "—"} – ${current ? "present" : end ? format(end, "MMM yyyy") : "—"}`;

export default async function CandidatePage({ params, searchParams }: PageProps<"/app/candidates/[id]">) {
  const user = await requireUser();
  const { id } = await params;
  const { from } = await searchParams;
  if (!z.string().uuid().safeParse(id).success) notFound();
  const context = from === "application" || from === "sourcing" ? from : "search";
  const c = await viewCandidate(user, id, context).catch((e) => {
    if (e instanceof ApiError && (e.code === "NOT_FOUND" || e.code === "FORBIDDEN")) notFound();
    throw e;
  });
  const results = await latestResults(c.id);

  return (
    <>
      <PageHeader
        title={c.fullName}
        description={c.headline ?? undefined}
        breadcrumbs={[{ label: "Candidates", href: "/app/candidates" }, { label: c.fullName }]}
        actions={c.canDownload ? <DownloadProfile id={c.id} name={c.fullName} /> : undefined}
      />
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          {c.summary && <Card><CardHeader title="About" /><CardBody><p className="whitespace-pre-line text-sm text-fg-muted">{c.summary}</p></CardBody></Card>}
          <Card>
            <CardHeader title="Experience" description={experienceLabel(c.totalExperienceMonths)} />
            <CardBody>
              {c.experiences.length === 0 ? <p className="text-sm text-fg-muted">No experience added.</p> : (
                <ul className="space-y-3">
                  {c.experiences.map((e) => (
                    <li key={e.id} className="flex gap-3">
                      <Briefcase className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                      <div><p className="text-sm font-medium">{e.title}, {e.companyName}</p><p className="text-xs text-fg-muted">{span(e.startDate, e.endDate, e.isCurrent)}{e.location ? ` · ${e.location}` : ""}</p>{e.description && <p className="mt-1 text-[13px] text-fg-muted">{e.description}</p>}</div>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Education" />
            <CardBody>
              {c.educations.length === 0 ? <p className="text-sm text-fg-muted">No education added.</p> : (
                <ul className="space-y-3">
                  {c.educations.map((e) => (
                    <li key={e.id} className="flex gap-3">
                      <GraduationCap className="mt-0.5 size-4 shrink-0 text-fg-subtle" />
                      <div><p className="text-sm font-medium">{[e.qualification?.name, e.fieldOfStudy].filter(Boolean).join(", ") || "Study"}, {e.institutionName}</p><p className="text-xs text-fg-muted">{span(e.startDate, e.endDate, e.isCurrent)}{e.grade ? ` · ${e.grade}` : ""}</p></div>
                    </li>
                  ))}
                </ul>
              )}
            </CardBody>
          </Card>
        </div>
        <div className="space-y-4">
          <Card>
            <CardHeader title="At a glance" />
            <CardBody className="space-y-2 text-sm">
              <p className="flex items-center gap-2"><MapPin className="size-4 text-fg-subtle" />{c.city?.name ?? "City not given"}</p>
              <p>{c.openToWork ? <Badge tone="success">Open to work</Badge> : <Badge>Not looking</Badge>}</p>
              {c.noticePeriodDays !== null && <p className="text-fg-muted">Notice period: {c.noticePeriodDays} days</p>}
              {c.expectedSalary && <p className="text-fg-muted">Expects ₹{Number(c.expectedSalary).toLocaleString("en-IN")} a year</p>}
            </CardBody>
          </Card>
          <Card>
            <CardHeader title="Contact" />
            <CardBody className="space-y-2 text-sm">
              {c.contact ? (
                <>
                  <p className="flex items-center gap-2"><Mail className="size-4 text-fg-subtle" /><a href={`mailto:${c.contact.email}`} className="text-brand-700 hover:underline">{c.contact.email}</a></p>
                  {c.contact.phone && <p className="flex items-center gap-2"><Phone className="size-4 text-fg-subtle" />{c.contact.phone}</p>}
                </>
              ) : (
                <p className="flex items-start gap-2 text-fg-muted"><Lock className="mt-0.5 size-4 shrink-0" />This candidate has not allowed contact from recruiters. They can still apply to your jobs.</p>
              )}
            </CardBody>
          </Card>
          {results.length > 0 && (
            <Card>
              <CardHeader title="Assessments" description="Latest score on each Talentra assessment" />
              <CardBody className="space-y-1.5 text-sm">
                {results.map((r) => <p key={r.title} className="flex justify-between"><span>{r.title}</span><span className="font-medium tabular">{r.score}%</span></p>)}
              </CardBody>
            </Card>
          )}
          <Card>
            <CardHeader title="Skills" />
            <CardBody>{c.skills.length === 0 ? <p className="text-sm text-fg-muted">No skills added.</p> : <div className="flex flex-wrap gap-1">{c.skills.map((s) => <Badge key={s.skill.name}>{s.skill.name}</Badge>)}</div>}</CardBody>
          </Card>
        </div>
      </div>
    </>
  );
}
