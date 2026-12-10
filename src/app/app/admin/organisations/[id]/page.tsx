import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getOrganisation, MEMBER_ROLE_LABELS } from "@/server/organisations";
import { billingOverview, listPlans } from "@/server/billing";
import { hasPermission } from "@/lib/auth/permissions";
import { BillingWorkspace } from "@/app/app/billing/workspace";
import { OrganisationWorkspace } from "@/app/app/organisation/workspace";
import { VerificationDecision } from "../verification-decision";

export const metadata: Metadata = { title: "Organisation" };

export default async function AdminOrganisationPage({ params }: PageProps<"/app/admin/organisations/[id]">) {
  const user = await requirePermission("organisation:manage_all");
  const { id } = await params;
  const [org, cities, industries] = await Promise.all([
    getOrganisation(user, id),
    db.city.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, state: { select: { name: true } } } }),
    db.industry.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <>
      <PageHeader
        title={org.name}
        description={`${org.type[0].toUpperCase()}${org.type.slice(1)} · managed by a platform administrator. Every change is audited.`}
        breadcrumbs={[{ label: "Organisations", href: "/app/admin/organisations" }, { label: org.name }]}
        actions={org.verificationStatus === "pending" && <VerificationDecision id={org.id} name={org.name} />}
      />
      <OrganisationWorkspace org={org} currentUserId={user.id} cities={cities.map((c) => ({ id: c.id, label: `${c.name}, ${c.state.name}` }))} industries={industries} roleLabels={MEMBER_ROLE_LABELS} />
      {hasPermission(user.role, "billing:manage_all") && (
        <section aria-labelledby="org-billing" className="mt-10 space-y-4">
          <h2 id="org-billing" className="text-lg font-semibold text-fg">Billing</h2>
          <BillingWorkspace overview={await billingOverview(user, org.id)} plans={await listPlans(user)} />
        </section>
      )}
    </>
  );
}
