import type { Metadata } from "next";
import Link from "next/link";
import { Award } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { requirePermission } from "@/lib/auth/session";
import { listAssessments, RETAKE_DAYS } from "@/server/assessments";

export const metadata: Metadata = { title: "Assessments" };

const date = (d: Date) => d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export default async function AssessmentsPage() {
  const user = await requirePermission("candidate:own_profile");
  const list = await listAssessments(user);
  return (
    <>
      <PageHeader title="Assessments" description={`Short timed tests. Your latest score shows on your profile to hiring teams who can see it. You can take each one once every ${RETAKE_DAYS} days.`} />
      {list.length === 0 ? (
        <Card><EmptyState icon={<Award />} title="No assessments yet" description="Assessments will appear here when they are added." /></Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {list.map((a) => (
            <Card key={a.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{a.title}</h2>
                {a.skillArea && <Badge>{a.skillArea}</Badge>}
              </div>
              {a.description && <p className="mt-1 text-[13px] text-fg-muted">{a.description}</p>}
              <p className="mt-2 text-xs text-fg-subtle">{a.questionCount} questions · {a.durationMin ?? 10} minutes</p>
              <div className="mt-auto flex items-center justify-between pt-4">
                {a.lastScore !== null ? <p className="text-[13px]">Last score <span className="font-semibold tabular">{a.lastScore}%</span>{a.lastAt && <span className="text-fg-muted"> · {date(a.lastAt)}</span>}</p> : <span className="text-[13px] text-fg-muted">Not taken</span>}
                {a.availableFrom ? <span className="text-xs text-fg-muted">Again from {date(a.availableFrom)}</span> : <Button size="sm" asChild><Link href={`/app/assessments/${a.id}`}>{a.lastScore !== null ? "Retake" : "Start"}</Link></Button>}
              </div>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
