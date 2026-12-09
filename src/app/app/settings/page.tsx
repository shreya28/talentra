import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { SecurityPanel } from "./security-panel";

export const metadata: Metadata = { title: "Settings & security" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings & security" description="Manage where you're signed in and review recent sign-in activity." breadcrumbs={[{ label: "Overview", href: "/app" }, { label: "Settings" }]} />
      <SecurityPanel />
    </>
  );
}
