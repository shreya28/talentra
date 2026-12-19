import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { format } from "date-fns";
import { Send } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PIPELINE_COLUMNS, STATUS_LABEL, STATUS_TONE } from "@/lib/applications/status";
import { cn } from "@/lib/utils";
import { CandidateActions } from "./candidate-actions";

export const metadata: Metadata = { title: "Applications" };

export default async function ApplicationsPage() {
  const user = await requireUser();
  if (!user.candidateProfileId) redirect("/app");

  const apps = await db.application.findMany({
    where: { candidateProfileId: user.candidateProfileId },
    orderBy: { statusChangedAt: "desc" },
    take: 200,
    select: {
      id: true, status: true, appliedAt: true, statusChangedAt: true,
      jobRequirement: { select: { title: true, slug: true, organisation: { select: { name: true } }, city: { select: { name: true } } } },
      interviews: { where: { status: "scheduled", scheduledAt: { gte: new Date() } }, orderBy: { scheduledAt: "asc" }, take: 1, select: { scheduledAt: true, mode: true, title: true, locationOrLink: true } },
      offers: { where: { status: "extended" }, orderBy: { createdAt: "desc" }, take: 1, select: { title: true, salary: true, currencyCode: true, joiningDate: true, expiresAt: true } },
    },
  });

  return (
    <>
      <PageHeader title="Applications" description="Track every application from submission to outcome." />
      {apps.length === 0 ? (
        <Card><EmptyState icon={<Send />} title="You haven't applied yet" description="When you apply to a job it will appear here with live status updates." action={<Button asChild size="sm"><Link href="/app/jobs">Find jobs</Link></Button>} /></Card>
      ) : (
        <Card>
          <Table>
            <THead>
              <tr><TH>Role</TH><TH>Progress</TH><TH>Status</TH><TH>Applied</TH><TH>Next step</TH><TH className="w-0" /></tr>
            </THead>
            <tbody>
              {apps.map((a) => {
                const stage = PIPELINE_COLUMNS.indexOf(a.status);
                return (
                  <TR key={a.id}>
                    <TD>
                      <Link href={`/app/jobs/${a.jobRequirement.slug}`} className="font-medium text-fg hover:text-brand-700">{a.jobRequirement.title}</Link>
                      <p className="text-xs text-fg-muted">{a.jobRequirement.organisation.name} · {a.jobRequirement.city?.name ?? "Remote"}</p>
                    </TD>
                    <TD>
                      <div className="flex gap-1" aria-label={`Stage ${stage + 1} of ${PIPELINE_COLUMNS.length}`}>
                        {PIPELINE_COLUMNS.map((s, i) => (
                          <span key={s} className={cn("h-1.5 w-6 rounded-full", stage >= 0 && i <= stage ? "bg-brand-600" : "bg-ink-150", stage < 0 && "bg-ink-150")} />
                        ))}
                      </div>
                    </TD>
                    <TD><Badge tone={STATUS_TONE[a.status]}>{STATUS_LABEL[a.status]}</Badge></TD>
                    <TD className="whitespace-nowrap">{format(a.appliedAt, "d MMM yyyy")}</TD>
                    <TD className="text-[13px]">
                      {a.interviews[0] ? (
                        <>
                          <span className="font-medium">{a.interviews[0].title}</span>: {format(a.interviews[0].scheduledAt, "d MMM, HH:mm")} ({a.interviews[0].mode.replace("_", " ")})
                          {a.interviews[0].locationOrLink && <span className="block max-w-56 truncate text-xs text-fg-muted">{a.interviews[0].locationOrLink}</span>}
                        </>
                      ) : a.offers[0] ? (
                        <>
                          <span className="font-medium">Offer: {a.offers[0].title}</span>, ₹{Number(a.offers[0].salary).toLocaleString("en-IN")} a year
                          <span className="block text-xs text-fg-muted">
                            {a.offers[0].joiningDate && <>Joining {format(a.offers[0].joiningDate, "d MMM yyyy")} · </>}
                            {a.offers[0].expiresAt && <>Answer by {format(a.offers[0].expiresAt, "d MMM yyyy")}</>}
                          </span>
                        </>
                      ) : a.status === "offered" ? "Respond to your offer" : "—"}
                    </TD>
                    <TD><CandidateActions id={a.id} status={a.status} /></TD>
                  </TR>
                );
              })}
            </tbody>
          </Table>
        </Card>
      )}
    </>
  );
}
