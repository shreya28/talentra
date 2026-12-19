import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Briefcase, GraduationCap } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, CardBody, CardHeader, EmptyState, Progress } from "@/components/ui/surface";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { daysAgo } from "@/lib/utils";
import { getLookups } from "@/server/jobs";
import { ProfileForm } from "./profile-form";
import { PlacementCell } from "./placement-cell";
import { institutionOptions } from "@/server/students";

export const metadata: Metadata = { title: "My profile" };

export default async function ProfilePage() {
  const user = await requireUser();
  if (!user.candidateProfileId) redirect("/app");
  const [p, lookups, views, institutions] = await Promise.all([
    db.candidateProfile.findUniqueOrThrow({
      where: { id: user.candidateProfileId },
      include: {
        user: { select: { fullName: true, phone: true, email: true } },
        institution: { select: { name: true } },
        skills: { select: { skillId: true } },
        experiences: { orderBy: { startDate: "desc" } },
        educations: { orderBy: { startDate: "desc" }, include: { qualification: { select: { name: true } } } },
      },
    }),
    getLookups(),
    db.profileView.count({ where: { candidateProfileId: user.candidateProfileId, viewedAt: { gte: daysAgo(30) } } }),
    institutionOptions(),
  ]);

  return (
    <>
      <PageHeader title="My profile" description="This is what hiring teams see, subject to your privacy settings." />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        <ProfileForm
          lookups={{ cities: lookups.cities, skills: lookups.skills }}
          initial={{
            fullName: p.user.fullName,
            phone: p.user.phone ?? "",
            headline: p.headline ?? "",
            summary: p.summary ?? "",
            cityId: p.cityId ?? "",
            experienceYears: Math.floor(p.totalExperienceMonths / 12),
            expectedSalary: p.expectedSalary ? Number(p.expectedSalary) : "",
            noticePeriodDays: p.noticePeriodDays ?? "",
            skillIds: p.skills.map((s) => s.skillId),
          }}
        />
        <div className="space-y-6">
          <Card>
            <CardHeader title="Profile strength" />
            <CardBody>
              <p className="font-display text-3xl font-semibold tabular">{p.completionScore}%</p>
              <Progress value={p.completionScore} className="mt-3" label="Profile completion" />
              <p className="mt-3 text-[13px] text-fg-muted">{views} profile view{views === 1 ? "" : "s"} in the last 30 days.</p>
            </CardBody>
          </Card>
          <PlacementCell institutions={institutions} current={{ institutionId: p.institutionId, institutionName: p.institution?.name ?? null, enrolmentNumber: p.enrolmentNumber, graduationYear: p.graduationYear }} />
          <Card>
            <CardHeader title="Experience" />
            {p.experiences.length === 0 ? (
              <EmptyState icon={<Briefcase />} title="No experience added" description="Adding and editing work history isn't available yet." />
            ) : (
              <ol className="relative mx-5 my-4 border-l border-line">
                {p.experiences.map((e) => (
                  <li key={e.id} className="mb-4 ml-4 last:mb-0">
                    <span className="absolute -left-1.5 mt-1.5 size-3 rounded-full border-2 border-surface bg-brand-500" />
                    <p className="text-sm font-medium">{e.title}</p>
                    <p className="text-[13px] text-fg-muted">{e.companyName}</p>
                    <p className="text-xs text-fg-subtle">{format(e.startDate, "MMM yyyy")} – {e.isCurrent ? "Present" : e.endDate ? format(e.endDate, "MMM yyyy") : "—"}</p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card>
            <CardHeader title="Education" />
            {p.educations.length === 0 ? (
              <EmptyState icon={<GraduationCap />} title="No education added" description="Adding and editing education isn't available yet." />
            ) : (
              <ul className="divide-y divide-line">
                {p.educations.map((e) => (
                  <li key={e.id} className="px-5 py-3">
                    <p className="text-sm font-medium">{e.qualification?.name ?? "Qualification"}{e.fieldOfStudy ? `, ${e.fieldOfStudy}` : ""}</p>
                    <p className="text-[13px] text-fg-muted">{e.institutionName}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
    </>
  );
}
