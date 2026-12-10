import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { listPlans } from "@/server/billing";
import { PlansWorkspace } from "./plans";

export const metadata: Metadata = { title: "Plans" };

export default async function AdminBillingPage() {
  const user = await requirePermission("billing:manage_all");
  return (
    <>
      <PageHeader
        title="Plans"
        description="The plan catalogue. Price changes apply to subscriptions started afterwards; current periods keep their terms. Every change is audited."
        breadcrumbs={[{ label: "Governance" }, { label: "Plans" }]}
      />
      <PlansWorkspace plans={await listPlans(user)} />
    </>
  );
}
