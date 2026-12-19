import type { Metadata } from "next";
import Link from "next/link";
import { FileSignature } from "lucide-react";
import { PageHeader, StatCard } from "@/components/shell/page-header";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { requirePermission } from "@/lib/auth/session";
import { listOffers } from "@/server/offers";
import { WithdrawOffer } from "./withdraw-offer";

export const metadata: Metadata = { title: "Offers" };

const TONE = { draft: "neutral", extended: "info", accepted: "success", declined: "danger", withdrawn: "neutral", expired: "warning" } as const;
const LABEL = { draft: "Draft", extended: "Awaiting answer", accepted: "Accepted", declined: "Declined", withdrawn: "Withdrawn", expired: "Expired" } as const;
const date = (d: Date | null) => (d ? d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—");

export default async function OffersPage() {
  const user = await requirePermission("offer:manage");
  const offers = await listOffers(user);
  const count = (s: keyof typeof LABEL) => offers.filter((o) => o.status === s).length;
  return (
    <>
      <PageHeader title="Offers" description="Written offers for the jobs you manage. Make an offer from an interviewed candidate's card in the pipeline." />
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard label="Awaiting answer" value={count("extended")} />
        <StatCard label="Accepted" value={count("accepted")} />
        <StatCard label="Declined" value={count("declined")} />
        <StatCard label="Expired or withdrawn" value={count("expired") + count("withdrawn")} />
      </div>
      <Card>
        {offers.length === 0 ? (
          <EmptyState icon={<FileSignature />} title="No offers yet" description="Interview a candidate, then choose Make offer from their card in the pipeline." />
        ) : (
          <Table>
            <THead><tr><TH>Candidate</TH><TH>Position</TH><TH className="text-right">Annual salary</TH><TH>Joining</TH><TH>Answer by</TH><TH>Status</TH><TH /></tr></THead>
            <tbody>
              {offers.map((o) => (
                <TR key={o.id}>
                  <TD className="font-medium">{o.application.candidateProfile.user.fullName}<span className="block text-xs font-normal text-fg-muted"><Link href={`/app/employer/pipeline?job=${o.application.jobRequirement.id}`} className="hover:underline">{o.application.jobRequirement.title}</Link></span></TD>
                  <TD>{o.title}</TD>
                  <TD className="text-right tabular">₹{Number(o.salary).toLocaleString("en-IN")}</TD>
                  <TD>{date(o.joiningDate)}</TD>
                  <TD>{o.status === "extended" ? date(o.expiresAt) : date(o.respondedAt)}</TD>
                  <TD><Badge tone={TONE[o.status]}>{LABEL[o.status]}</Badge></TD>
                  <TD className="text-right">{(o.status === "extended" || o.status === "draft") && <WithdrawOffer id={o.id} name={o.application.candidateProfile.user.fullName} />}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
    </>
  );
}
