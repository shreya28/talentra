import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getOrganisation, MEMBER_ROLE_LABELS } from "@/server/organisations";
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
    </>
  );
}
