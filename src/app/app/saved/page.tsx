import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Bookmark } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { JobCard } from "@/components/jobs/job-card";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/surface";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { jobCardSelect, publicJobsWhere } from "@/server/jobs";

export const metadata: Metadata = { title: "Saved jobs" };

export default async function SavedJobsPage() {
  const user = await requireUser();
  if (!user.candidateProfileId) redirect("/app");
  const bookmarks = await db.jobBookmark.findMany({
    where: { candidateProfileId: user.candidateProfileId, jobRequirement: publicJobsWhere() },
    orderBy: { createdAt: "desc" },
    select: { jobRequirement: { select: jobCardSelect } },
  });
  return (
    <>
      <PageHeader title="Saved jobs" description="Roles you bookmarked. Closed or expired jobs are hidden automatically." />
      {bookmarks.length === 0 ? (
        <Card><EmptyState icon={<Bookmark />} title="No saved jobs" description="Use the bookmark on any job to come back to it later." action={<Button size="sm" asChild><Link href="/app/jobs">Find jobs</Link></Button>} /></Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">{bookmarks.map((b) => <JobCard key={b.jobRequirement.id} job={b.jobRequirement} />)}</div>
      )}
    </>
  );
}
