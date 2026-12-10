import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { requirePermission } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { AiOperationsWorkspace } from "./workspace";

export const metadata: Metadata = { title: "AI operations" };

export default async function AiOperationsPage() {
  // Provider and model names are internal, so the page is for platform administrators only.
  // Changing routing or prices affects spend and needs billing:manage_all (super administrators).
  const user = await requirePermission("analytics:platform");
  return (
    <>
      <PageHeader
        title="AI operations"
        description="Every model call, its cost, speed and outcome; provider routing, fallback order and health. No prompt or answer text is stored."
        breadcrumbs={[{ label: "Governance" }, { label: "AI operations" }]}
      />
      <AiOperationsWorkspace canConfigure={hasPermission(user.role, "billing:manage_all")} />
    </>
  );
}
