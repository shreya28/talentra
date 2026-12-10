"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award, Ban, Bell, Bookmark, Briefcase, Building2, Calendar, ChartLine, Database, FileSignature, FileText,
  GraduationCap, Inbox, Kanban, LayoutDashboard, Megaphone, ScrollText, Search, Send, ShieldCheck, Sparkles, UserRound, Users, Wallet, Activity, Workflow,
  type LucideIcon,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { cn } from "@/lib/utils";
import type { NavSection } from "./nav-config";

const ICONS: Record<string, LucideIcon> = {
  award: Award, ban: Ban, bell: Bell, bookmark: Bookmark, briefcase: Briefcase, "building-2": Building2, calendar: Calendar,
  "chart-line": ChartLine, database: Database, "file-signature": FileSignature, "file-text": FileText, "graduation-cap": GraduationCap,
  inbox: Inbox, kanban: Kanban, "layout-dashboard": LayoutDashboard, megaphone: Megaphone, "scroll-text": ScrollText, search: Search,
  send: Send, "shield-check": ShieldCheck, sparkles: Sparkles, "user-round": UserRound, users: Users, wallet: Wallet, workflow: Workflow, activity: Activity,
};

export function Sidebar({ sections, roleLabel, orgName, onNavigate }: { sections: NavSection[]; roleLabel: string; orgName?: string | null; onNavigate?: () => void }) {
  const pathname = usePathname();
  const isActive = (href: string) => (href === "/app" ? pathname === "/app" : pathname === href || pathname.startsWith(`${href}/`));

  return (
    <nav aria-label="Main" className="flex h-full flex-col bg-navy-900 text-white">
      <div className="flex h-14 items-center px-4">
        <Link href="/app" onClick={onNavigate}>
          <Logo inverted />
        </Link>
      </div>
      <div className="mx-3 mb-2 rounded-md border border-white/8 bg-white/[0.04] px-3 py-2">
        <p className="truncate text-[13px] font-medium text-white/90">{orgName ?? "Personal workspace"}</p>
        <p className="text-2xs text-white/45">{roleLabel}</p>
      </div>
      <div className="flex-1 overflow-y-auto px-3 pb-4">
        {sections.map((section, i) => (
          <div key={i} className="mt-4 first:mt-2">
            {section.title && <p className="px-2 pb-1.5 text-2xs font-medium uppercase tracking-wider text-white/35">{section.title}</p>}
            <ul className="flex flex-col gap-0.5">
              {section.items.map((item) => {
                const Icon = ICONS[item.icon] ?? LayoutDashboard;
                if (item.ready === false) {
                  return (
                    <li key={item.href}>
                      <span
                        aria-disabled
                        title="Not available yet"
                        className="flex h-8 cursor-not-allowed items-center gap-2.5 rounded-md px-2 text-[13px] text-white/30"
                      >
                        <Icon className="size-4" />
                        {item.label}
                        <span className="ml-auto rounded-xs bg-white/6 px-1 text-[10px] text-white/40">Not yet</span>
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
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "relative flex h-8 items-center gap-2.5 rounded-md px-2 text-[13px] transition-colors",
                        active ? "bg-white/10 font-medium text-white" : "text-white/65 hover:bg-white/[0.06] hover:text-white",
                      )}
                    >
                      {active && <span className="absolute -left-3 h-4 w-0.5 rounded-r bg-brand-400" />}
                      <Icon className={cn("size-4", active ? "text-brand-300" : "text-white/45")} />
                      {item.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </div>
    </nav>
  );
}
