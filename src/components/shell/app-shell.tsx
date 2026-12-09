"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { Bell, LogOut, Menu as MenuIcon, Settings, ShieldCheck } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { api } from "@/lib/api/client";
import { Sidebar } from "./sidebar";
import { CommandSearch } from "./command-search";
import type { NavSection } from "./nav-config";

type ShellUser = { fullName: string; email: string; roleLabel: string; orgName: string | null; unread: number; isCandidate: boolean };

export function AppShell({ user, nav, children }: { user: ShellUser; nav: NavSection[]; children: React.ReactNode }) {
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

  async function signOut() {
    setSigningOut(true);
    try {
      await api("/api/auth/sign-out", { method: "POST" });
      router.replace("/sign-in");
      router.refresh();
    } catch {
      toast.error("Could not sign out. Try again.");
      setSigningOut(false);
    }
  }

  return (
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <Sidebar sections={nav} roleLabel={user.roleLabel} orgName={user.orgName} />
      </aside>

      <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-navy-950/40 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 w-64 lg:hidden data-[state=open]:animate-fade-in">
            <D.Title className="sr-only">Navigation</D.Title>
            <D.Description className="sr-only">Main navigation</D.Description>
            <Sidebar sections={nav} roleLabel={user.roleLabel} orgName={user.orgName} onNavigate={() => setMobileOpen(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-line bg-surface/85 px-4 backdrop-blur sm:px-6">
          <Button variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
            <MenuIcon />
          </Button>
          <CommandSearch nav={nav} />
          <div className="ml-auto flex items-center gap-1.5">
            <Button variant="ghost" size="icon-sm" asChild aria-label={`Notifications${user.unread ? `, ${user.unread} unread` : ""}`}>
              <Link href="/app/notifications" className="relative">
                <Bell />
                {user.unread > 0 && (
                  <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-brand-600 text-[9px] font-semibold text-white tabular">
                    {user.unread > 9 ? "9+" : user.unread}
                  </span>
                )}
              </Link>
            </Button>
            <Menu>
              <MenuTrigger asChild>
                <button className="flex items-center gap-2 rounded-md py-1 pl-1 pr-2 hover:bg-ink-100" aria-label="Account menu">
                  <Avatar name={user.fullName} className="size-7" />
                  <span className="hidden text-left sm:block">
                    <span className="block max-w-36 truncate text-[13px] font-medium leading-tight text-fg">{user.fullName}</span>
                    <span className="block text-2xs leading-tight text-fg-muted">{user.roleLabel}</span>
                  </span>
                </button>
              </MenuTrigger>
              <MenuContent>
                <MenuLabel>{user.email}</MenuLabel>
                {user.isCandidate && (
                  <MenuItem onSelect={() => router.push("/app/privacy")}>
                    <ShieldCheck /> Privacy & blocking
                  </MenuItem>
                )}
                <MenuItem onSelect={() => router.push("/app/settings")}>
                  <Settings /> Settings & security
                </MenuItem>
                <MenuSeparator />
                <MenuItem destructive disabled={signingOut} onSelect={signOut}>
                  <LogOut /> Sign out
                </MenuItem>
              </MenuContent>
            </Menu>
          </div>
        </header>
        <main className="flex-1 px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
  );
}
