import type { Metadata } from "next";
import { Wallet } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, EmptyState } from "@/components/ui/surface";
import { requirePermission } from "@/lib/auth/session";
import { billingOverview } from "@/server/billing";
import { BillingWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Billing" };

export default async function BillingPage() {
  const user = await requirePermission("billing:manage_own");
  if (!user.organisationId) {
    return (
      <>
        <PageHeader title="Billing" />
        <Card><EmptyState icon={<Wallet />} title="No organisation billing" description="Billing here covers an organisation's plan, licences and wallet." /></Card>
      </>
    );
  }
  const overview = await billingOverview(user, user.organisationId);
  return (
    <>
      <PageHeader title="Billing" description={`Plan, licences, seats and wallet for ${overview.organisation.name}. Amounts in Indian rupees.`} />
      <BillingWorkspace overview={overview} />
    </>
  );
}
