import type { Metadata } from "next";
import { PageHeader } from "@/components/shell/page-header";
import { NotificationCenter } from "./notification-center";

export const metadata: Metadata = { title: "Notifications" };

export default function NotificationsPage() {
  return (
    <>
      <PageHeader title="Notifications" description="Updates about your applications, jobs and account." />
      <NotificationCenter />
    </>
  );
}
