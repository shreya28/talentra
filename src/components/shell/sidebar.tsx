"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award, Ban, Bell, Cog, Bookmark, Briefcase, Building2, Calendar, ChartLine, Database, FileSignature, FileText,
  GraduationCap, Inbox, Kanban, LayoutDashboard, Megaphone, ScrollText, Search, Send, ShieldCheck, Sparkles, UserRound, Users, Wallet, Activity, Workflow,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { SidebarKairi } from "@/components/kairi/sidebar-kairi";
import { cn } from "@/lib/utils";
import type { NavSection } from "./nav-config";

const ICONS: Record<string, LucideIcon> = {
  award: Award, ban: Ban, bell: Bell, cog: Cog, bookmark: Bookmark, briefcase: Briefcase, "building-2": Building2, calendar: Calendar,
  "chart-line": ChartLine, database: Database, "file-signature": FileSignature, "file-text": FileText, "graduation-cap": GraduationCap,
  inbox: Inbox, kanban: Kanban, "layout-dashboard": LayoutDashboard, megaphone: Megaphone, "scroll-text": ScrollText, search: Search,
  send: Send, "shield-check": ShieldCheck, sparkles: Sparkles, "user-round": UserRound, users: Users, wallet: Wallet, workflow: Workflow, activity: Activity,
};

export function Sidebar({ sections, roleLabel, orgName, onNavigate }: { sections: NavSection[]; roleLabel: string; orgName?: string | null; onNavigate?: () => void }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <nav aria-label="Main" className="relative flex h-full flex-col overflow-hidden border-r border-brand-100 bg-[linear-gradient(180deg,#f7f2ff_0%,#fff6fa_55%,#f3fbff_100%)] text-fg midnight:border-glass midnight:bg-none midnight:bg-[#191929] classic:border-navy-800 classic:bg-navy-900 classic:bg-none classic:text-white">
      <div aria-hidden className="pointer-events-none absolute -left-10 top-24 size-40 rounded-full bg-pink/50 blur-3xl classic:hidden" />
      <div aria-hidden className="pointer-events-none absolute -right-12 bottom-24 size-44 rounded-full bg-mint/50 blur-3xl classic:hidden" />
      <div className="relative flex h-16 items-center px-4">
        <Link href="/app" onClick={onNavigate} className="rounded-md">
          <Logo onDark="classic" />
        </Link>
      </div>
      <div data-tour="workspace" className="relative mx-3 mb-2 rounded-lg border border-glass/80 bg-surface/70 px-3 py-2 shadow-xs backdrop-blur classic:rounded-md classic:border-white/10 classic:bg-white/[0.05] classic:shadow-none">
        <p className="truncate text-[13px] font-semibold text-fg classic:text-white">{orgName ?? "Personal workspace"}</p>
        <p className="text-2xs text-fg-muted classic:text-white/70">{roleLabel}</p>
      </div>
      <div className="relative flex-1 overflow-y-auto px-3 pb-4">
        {sections.map((section, i) => (
          <div key={i} className="mt-4 first:mt-2">
            {section.title && (
              <p className="flex items-center gap-2 px-2 pb-1.5 text-2xs font-bold uppercase tracking-wider text-brand-700 classic:text-white/55 midnight:text-brand-600">
                {section.title}
                <span aria-hidden className="h-px flex-1 bg-gradient-to-r from-brand-200 to-transparent classic:from-white/15 midnight:from-glass" />
              </p>
            )}
            <ul className="flex flex-col gap-1">
              {section.items.map((item) => {
                const Icon = ICONS[item.icon] ?? LayoutDashboard;
                if (item.ready === false) {
                  return (
                    <li key={item.href}>
                      <span
                        aria-disabled
                        title="Not available yet"
                        className="flex h-10 cursor-not-allowed items-center gap-2.5 rounded-xl px-2 text-sm text-fg-subtle classic:text-white/45"
                      >
                        <span className="grid size-7 place-items-center rounded-lg bg-surface/40 classic:bg-white/[0.04] midnight:bg-glass"><Icon className="size-4" /></span>
                        {item.label}
                        <span className="ml-auto rounded-xs bg-ink-100 px-1 text-[10px] text-fg-subtle classic:bg-white/10 classic:text-white/60">Not yet</span>
                      </span>
                    </li>
                  );
                }
                const active = isActive(item.href);
                return (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      onClick={onNavigate}
                      data-tour={`nav:${item.href}`}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "group relative flex h-10 items-center gap-2.5 rounded-xl px-2 text-sm transition-all duration-200",
                        active
                          ? [
                              "bg-gradient-to-r from-surface to-pink/50 font-semibold text-fg shadow-sm ring-1 ring-brand-100",
                              "classic:from-brand-500/30 classic:to-brand-500/5 classic:text-white classic:shadow-none classic:ring-white/10",
                              "midnight:from-[rgb(185_167_245/0.2)] midnight:to-[rgb(221_175_201/0.08)] midnight:ring-glass",
                            ]
                          : [
                              "font-medium text-ink-600 hover:translate-x-1 hover:bg-surface/70 hover:text-fg",
                              "classic:text-white/75 classic:hover:bg-white/[0.07] classic:hover:text-white",
                              "midnight:hover:bg-glass",
                            ],
                      )}
                    >
                      {active && (
                        <span className="absolute -left-3 h-6 w-1 rounded-r-full bg-gradient-to-b from-brand-400 to-pink classic:from-brand-300 classic:to-brand-500 midnight:from-[#b9a7f5] midnight:to-[#ddafc9]" />
                      )}
                      <span
                        className={cn(
                          "grid size-7 shrink-0 place-items-center rounded-lg transition-all duration-200",
                          active
                            ? "bg-gradient-to-br from-brand-500 to-rose text-on-accent shadow-sm classic:from-brand-400 classic:to-brand-600 classic:text-white midnight:from-[#b9a7f5] midnight:to-[#ddafc9]"
                            : [
                                "bg-surface/70 text-brand-500 ring-1 ring-brand-100/80 group-hover:scale-110 group-hover:bg-surface group-hover:text-brand-600",
                                "classic:bg-white/[0.06] classic:text-white/60 classic:ring-white/10 classic:group-hover:bg-white/10 classic:group-hover:text-white",
                                "midnight:bg-glass midnight:ring-glass",
                              ],
                        )}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="truncate">{item.label}</span>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
      <SidebarKairi onNavigate={onNavigate} />
    </nav>
  );
}
