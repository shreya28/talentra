import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Inbox } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, EmptyState } from "@/components/ui/surface";
import { requireUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { manageableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { consultantOptions, listSourcingRequests } from "@/server/sourcing";
import { NewRequestButton, RequestList } from "./sourcing-workspace";

export const metadata: Metadata = { title: "Sourcing requests" };

export default async function SourcingPage() {
  const user = await requireUser();
  const canRequest = hasPermission(user.role, "sourcing:request");
  const isConsultant = user.role === "consultant";
  if (!canRequest && !hasPermission(user.role, "sourcing:respond")) redirect("/app");
  const [requests, jobs, consultants] = await Promise.all([
    listSourcingRequests(user),
    canRequest ? db.jobRequirement.findMany({ where: { AND: [manageableJobsWhere(user), { status: "published", isOpenToConsultants: true }] }, orderBy: { publishedAt: "desc" }, take: 200, select: { id: true, title: true } }) : [],
    canRequest ? consultantOptions() : [],
  ]);
  return (
    <>
      <PageHeader
        title="Sourcing requests"
        description={isConsultant ? "Companies asking you to find candidates. Accept a request, then submit candidates who have agreed to be contacted." : "Ask a consultant to find candidates for a job that is published and open to consultants."}
        actions={canRequest ? <NewRequestButton jobs={jobs} consultants={consultants} /> : undefined}
      />
      {requests.length === 0 ? (
        <Card><EmptyState icon={<Inbox />} title="No sourcing requests" description={isConsultant ? "Requests from companies appear here." : "Send a request to a consultant to start."} /></Card>
      ) : (
        <RequestList
          isConsultant={isConsultant}
          rows={requests.map((r) => ({
            id: r.id, status: r.status, targetCount: r.targetCount, message: r.message, declineReason: r.declineReason, createdAt: r.createdAt.toISOString(),
            consultant: r.consultant.fullName, requestedBy: r.requestedBy.fullName, job: r.jobRequirement.title, jobId: r.jobRequirement.id,
            company: r.jobRequirement.organisation.name, city: r.jobRequirement.city?.name ?? "Remote", submitted: r._count.shortlist,
          }))}
        />
      )}
    </>
  );
}
