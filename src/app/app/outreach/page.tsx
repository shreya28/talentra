import type { Metadata } from "next";
import { Megaphone } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requirePermission } from "@/lib/auth/session";
import { workableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { listOutreach } from "@/server/sourcing";
import { NewOutreachButton, SendQueued } from "./outreach-workspace";

export const metadata: Metadata = { title: "Outreach" };

const TONE = { draft: "neutral", queued: "warning", sent: "success", failed: "danger" } as const;
const LABEL = { draft: "Draft", queued: "Waiting to send", sent: "Sent", failed: "Not delivered" } as const;

export default async function OutreachPage() {
  const user = await requirePermission("outreach:send");
  const [batches, jobs] = await Promise.all([
    listOutreach(user),
    db.jobRequirement.findMany({ where: { AND: [workableJobsWhere(user), { status: "published" }] }, orderBy: { publishedAt: "desc" }, take: 200, select: { id: true, title: true } }),
  ]);
  return (
    <>
      <PageHeader
        title="Outreach"
        description="Message candidates who allow contact from recruiters. Messages arrive in the candidate's Talentra notifications; email and SMS are not connected yet."
        actions={<NewOutreachButton jobs={jobs} />}
      />
      <Card>
        {batches.length === 0 ? (
          <EmptyState icon={<Megaphone />} title="No outreach yet" description="Send a message about a job to candidates who are open to contact." />
        ) : (
          <Table>
            <THead><tr><TH>Subject</TH><TH>Job</TH><TH className="text-right">Delivered</TH><TH>Date</TH><TH>Status</TH><TH /></tr></THead>
            <tbody>
              {batches.map((b) => (
                <TR key={b.id}>
                  <TD className="font-medium">{b.subject}<span className="block max-w-md truncate text-xs font-normal text-fg-muted">{b.body}</span></TD>
                  <TD>{b.jobRequirement?.title ?? "—"}</TD>
                  <TD className="text-right tabular">{b.recipients.length} of {b._count.recipients}</TD>
                  <TD className="whitespace-nowrap">{(b.sentAt ?? b.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</TD>
                  <TD><Badge tone={TONE[b.status]}>{LABEL[b.status]}</Badge></TD>
                  <TD className="text-right">{(b.status === "queued" || b.status === "draft") && <SendQueued id={b.id} />}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
