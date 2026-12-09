import { redirect } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { NAV } from "@/components/shell/nav-config";
import { getSessionUser } from "@/lib/auth/session";
import { ROLE_LABELS } from "@/lib/auth/permissions";
import { db } from "@/lib/db";

export default async function AppLayout({ children }: LayoutProps<"/app">) {
  const user = await getSessionUser();
  // A cookie whose session is gone must be cleared, or the proxy bounces /sign-in back here.
  if (!user) redirect("/api/auth/session-ended");

  const [org, unread] = await Promise.all([
    user.organisationId ? db.organisation.findUnique({ where: { id: user.organisationId }, select: { name: true } }) : null,
    db.notification.count({ where: { userId: user.id, readAt: null } }),
  ]);

  return (
    <AppShell
      user={{
        fullName: user.fullName,
        email: user.email,
        roleLabel: ROLE_LABELS[user.role],
        // Platform admins belong to no organisation; their workspace is the whole platform.
        orgName: org?.name ?? (user.role === "admin" || user.role === "super_admin" ? "Platform administration" : null),
        unread,
        isCandidate: user.role === "candidate",
      }}
      nav={NAV[user.role]}
    >
      {children}
    </AppShell>
  );
}
