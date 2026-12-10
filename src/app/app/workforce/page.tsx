import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { requireUser } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { ApiError } from "@/lib/api/errors";
import { WorkforceWorkspace } from "./workspace";

export const metadata: Metadata = { title: "Workforce intelligence" };

export default async function WorkforcePage() {
  // Same rule as the backend: platform analytics, or organisation analytics for people who run
  // their organisation's jobs. The backend checks it again on every call and fixes the scope.
  const user = await requireUser();
  const platform = hasPermission(user.role, "analytics:platform");
  if (!platform && !(hasPermission(user.role, "analytics:organisation") && hasPermission(user.role, "job:manage_org"))) {
    throw new ApiError("FORBIDDEN", "You do not have access to workforce intelligence");
  }
  return (
    <>
      <PageHeader
        title="Workforce intelligence"
        description={platform
          ? "Hiring funnel, recruitment trends, skill demand and forecasts across the platform, from the analytics warehouse."
          : "Your organisation's hiring funnel, recruitment trends, skill demand and forecasts, from the analytics warehouse."}
        breadcrumbs={[{ label: "Analytics" }, { label: "Workforce intelligence" }]}
      />
      <WorkforceWorkspace platform={platform} />
    </>
  );
}
