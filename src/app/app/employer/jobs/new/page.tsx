import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { getLookups } from "@/server/jobs";
import { JobForm } from "./job-form";

export const metadata: Metadata = { title: "Post a job" };

export default async function NewJobPage() {
  const user = await requirePermission("job:create");
  // Jobs are posted into the poster's own organisation; platform admins have none.
  if (!user.organisationId) redirect("/app/employer/jobs");
  const lookups = await getLookups();
  return (
    <>
      <PageHeader title="Post a job" description="Jobs are saved as drafts. Publish when you're ready for applicants." breadcrumbs={[{ label: "Jobs", href: "/app/employer/jobs" }, { label: "New job" }]} />
      <JobForm lookups={lookups} />
    </>
  );
}
