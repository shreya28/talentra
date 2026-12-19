import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { SecurityPanel } from "./security-panel";

export const metadata: Metadata = { title: "Settings & security" };

export default async function SettingsPage({ searchParams }: PageProps<"/app/settings">) {
  const { google } = await searchParams;
  return (
    <>
      <PageHeader title="Settings & security" description="Manage how and where you sign in, and review recent sign-in activity." breadcrumbs={[{ label: "Overview", href: "/app" }, { label: "Settings" }]} />
      <SecurityPanel googleCode={typeof google === "string" ? google : undefined} />
    </>
  );
}
