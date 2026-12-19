"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { Bell, LogOut, Menu as MenuIcon, Settings, ShieldCheck, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Avatar } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { api } from "@/lib/api/client";
import { KAIRI_STORAGE_KEYS, KairiProvider, useKairi } from "@/components/kairi/kairi-provider";
import { ThemeToggle } from "@/components/theme-toggle";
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
      // Kairi's conversation belongs to this person; the next one on this browser starts fresh.
      for (const k of KAIRI_STORAGE_KEYS) sessionStorage.removeItem(k);
      router.replace("/sign-in");
      router.refresh();
    } catch {
      toast.error("Could not sign out. Try again.");
      setSigningOut(false);
    }
  }

  return (
    <KairiProvider firstName={user.fullName.split(" ")[0] || "there"} nav={nav}>
    <div className="flex min-h-screen">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 lg:block">
        <Sidebar sections={nav} roleLabel={user.roleLabel} orgName={user.orgName} />
      </aside>

      <D.Root open={mobileOpen} onOpenChange={setMobileOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-scrim/30 backdrop-blur-[2px] lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 w-64 lg:hidden data-[state=open]:animate-fade-in">
            <D.Title className="sr-only">Navigation</D.Title>
            <D.Description className="sr-only">Main navigation</D.Description>
            <Sidebar sections={nav} roleLabel={user.roleLabel} orgName={user.orgName} onNavigate={() => setMobileOpen(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>

      <div className="flex min-w-0 flex-1 flex-col lg:pl-60">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-glass/70 bg-warm-white/75 px-4 shadow-[0_1px_0_rgb(185_167_245/0.18)] backdrop-blur-xl sm:px-6 classic:h-14 classic:border-line classic:bg-surface/85 classic:shadow-none">
          <Button data-tour="menu" variant="ghost" size="icon-sm" className="lg:hidden" aria-label="Open navigation" onClick={() => setMobileOpen(true)}>
            <MenuIcon />
          </Button>
          <div data-tour="search" className="min-w-0 flex-1 sm:w-72 sm:flex-none">
            <CommandSearch nav={nav} />
          </div>
          <div className="ml-auto flex items-center gap-1.5">
            <TourButton />
            <ThemeToggle className="hidden sm:inline-flex" />
            <ThemeToggle compact className="sm:hidden" />
            <Button data-tour="notifications" variant="ghost" size="icon-sm" asChild aria-label={`Notifications${user.unread ? `, ${user.unread} unread` : ""}`}>
              <Link href="/app/notifications" className="relative">
                <Bell />
                {user.unread > 0 && (
                  <span className="absolute right-1 top-1 flex size-4 items-center justify-center rounded-full bg-gradient-to-br from-brand-500 to-rose text-[9px] font-semibold text-on-accent tabular ring-2 ring-surface">
                    {user.unread > 9 ? "9+" : user.unread}
                  </span>
                )}
              </Link>
            </Button>
            <Menu>
              <MenuTrigger asChild>
                <button data-tour="account" className="flex items-center gap-2 rounded-md py-1 pl-1 pr-2 hover:bg-brand-50" aria-label="Account menu">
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
        <main className="flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8">{children}</main>
      </div>
    </div>
    </KairiProvider>
  );
}

function TourButton() {
  const { startTour } = useKairi();
  return (
    <Button variant="secondary" size="sm" onClick={startTour} className="hidden border-brand-100 bg-gradient-to-r from-brand-50 to-pink/40 md:inline-flex classic:border-line-strong classic:bg-none">
      <Sparkles className="text-brand-600" /> Take a Tour with Kairi
    </Button>
  );
}
