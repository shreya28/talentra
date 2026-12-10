import type { Metadata } from "next";
import { Building2 } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Card, EmptyState } from "@/components/ui/surface";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { getOrganisation, MEMBER_ROLE_LABELS } from "@/server/organisations";
import { OrganisationWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Organisation" };

const TYPE_LABEL = { employer: "Company", client: "Client company", consultancy: "Consultancy", institution: "Institution" } as const;

export default async function OrganisationPage() {
  const user = await requireUser();
  if (!user.organisationId) {
    return (
      <>
        <PageHeader title="Organisation" />
        <Card><EmptyState icon={<Building2 />} title="You are not part of an organisation" description="Organisation administrators add people by invitation." /></Card>
      </>
    );
  }
  const [org, cities, industries] = await Promise.all([
    getOrganisation(user, user.organisationId),
    db.city.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true, state: { select: { name: true } } } }),
    db.industry.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return (
    <>
      <PageHeader
        title={org.name}
        description={`${TYPE_LABEL[org.type]} profile, offices and team.${org.canManage ? "" : " Only organisation administrators can change these details."}`}
      />
      <OrganisationWorkspace
        org={org}
        currentUserId={user.id}
        cities={cities.map((c) => ({ id: c.id, label: `${c.name}, ${c.state.name}` }))}
        industries={industries}
        roleLabels={MEMBER_ROLE_LABELS}
      />
    </>
  );
}
