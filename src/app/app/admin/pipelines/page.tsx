import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { PipelinesWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Data pipelines" };

export default async function PipelinesPage() {
  // The warehouse spans every organisation, so this is for platform administrators only.
  // The backend checks the same permission on every call.
  await requirePermission("analytics:platform");
  return (
    <>
      <PageHeader
        title="Data pipelines"
        description="Loads into the analytics warehouse, their freshness, and the records that failed or were flagged by data quality checks."
        breadcrumbs={[{ label: "Governance" }, { label: "Data pipelines" }]}
      />
      <PipelinesWorkspace />
    </>
  );
}
