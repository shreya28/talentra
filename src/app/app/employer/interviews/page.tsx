import type { Metadata } from "next";
import Link from "next/link";
import { CalendarDays } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, EmptyState } from "@/components/ui/surface";
import { requirePermission } from "@/lib/auth/session";
import { cn } from "@/lib/utils";
import { listInterviews } from "@/server/interviews";
import { InterviewList } from "./interview-list";

export const metadata: Metadata = { title: "Interviews" };

export default async function InterviewsPage({ searchParams }: PageProps<"/app/employer/interviews">) {
  const user = await requirePermission("interview:manage");
  const { view } = await searchParams;
  const range = view === "past" ? "past" : "upcoming";
  const rows = await listInterviews(user, range);
  const tab = (v: "upcoming" | "past", label: string) => (
    <Link href={v === "past" ? "?view=past" : "?"} aria-current={range === v ? "page" : undefined} className={cn("rounded-md px-3 py-1.5 text-[13px] font-medium", range === v ? "bg-surface text-fg shadow-xs ring-1 ring-line" : "text-fg-muted hover:text-fg")}>{label}</Link>
  );
  return (
    <>
      <PageHeader title="Interviews" description="Interviews for the jobs you work on. Schedule new ones from a candidate's card in the pipeline." actions={<div className="flex gap-1 rounded-lg bg-ink-100 p-1">{tab("upcoming", "Upcoming")}{tab("past", "Past")}</div>} />
      {rows.length === 0 ? (
        <Card><EmptyState icon={<CalendarDays />} title={range === "upcoming" ? "No upcoming interviews" : "No past interviews"} description="Shortlist a candidate in the pipeline, then choose Schedule interview from their card." /></Card>
      ) : (
        <InterviewList
          userId={user.id}
          rows={rows.map((r) => ({
            id: r.id, round: r.round, title: r.title, mode: r.mode, scheduledAt: r.scheduledAt.toISOString(), durationMinutes: r.durationMinutes, locationOrLink: r.locationOrLink, status: r.status,
            interviewer: r.interviewer?.fullName ?? null, candidate: r.application.candidateProfile.user.fullName, job: r.application.jobRequirement.title, jobId: r.application.jobRequirement.id,
            feedback: r.feedback.map((f) => ({ authorId: f.authorId, author: f.author.fullName, rating: f.rating, recommendation: f.recommendation, strengths: f.strengths, concerns: f.concerns })),
          }))}
        />
      )}
    </>
  );
}
