import type { Role } from "@/lib/auth/permissions";

/** Icon names map to lucide components in the client sidebar (keeps this file server-safe). */
export type NavItem = { label: string; href: string; icon: string; ready?: boolean };
export type NavSection = { title?: string; items: NavItem[] };

// `ready: false` items render as disabled "Not available yet" entries, never as dead links.
const candidate: NavSection[] = [
  { items: [
    { label: "Overview", href: "/app", icon: "layout-dashboard" },
    { label: "Find jobs", href: "/app/jobs", icon: "search" },
    { label: "Applications", href: "/app/applications", icon: "send" },
    { label: "Saved jobs", href: "/app/saved", icon: "bookmark" },
    { label: "AI Intelligence", href: "/app/intelligence", icon: "sparkles" },
  ] },
  { title: "Profile", items: [
    { label: "My profile", href: "/app/profile", icon: "user-round" },
    { label: "Resumes", href: "/app/resumes", icon: "file-text" },
    { label: "Assessments", href: "/app/assessments", icon: "award" },
  ] },
  { title: "Account", items: [
    { label: "Privacy & blocking", href: "/app/privacy", icon: "shield-check" },
    { label: "Notifications", href: "/app/notifications", icon: "bell" },
  ] },
];

const employer: NavSection[] = [
  { items: [
    { label: "Overview", href: "/app", icon: "layout-dashboard" },
    { label: "Jobs", href: "/app/employer/jobs", icon: "briefcase" },
    { label: "Pipeline", href: "/app/employer/pipeline", icon: "kanban" },
    { label: "AI Intelligence", href: "/app/intelligence", icon: "sparkles" },
    { label: "Candidates", href: "/app/candidates", icon: "users" },
  ] },
  { title: "Hiring", items: [
    { label: "Interviews", href: "/app/employer/interviews", icon: "calendar" },
    { label: "Offers", href: "/app/employer/offers", icon: "file-signature" },
    { label: "Sourcing requests", href: "/app/sourcing", icon: "inbox" },
    { label: "Outreach", href: "/app/outreach", icon: "megaphone" },
    { label: "Workforce intelligence", href: "/app/workforce", icon: "chart-line" },
  ] },
  { title: "Organisation", items: [
    { label: "Company", href: "/app/organisation", icon: "building-2" },
    { label: "Billing", href: "/app/billing", icon: "wallet" },
    { label: "Notifications", href: "/app/notifications", icon: "bell" },
  ] },
];

const recruiter: NavSection[] = [
  { items: [
    { label: "Overview", href: "/app", icon: "layout-dashboard" },
    { label: "Assigned jobs", href: "/app/employer/jobs", icon: "briefcase" },
    { label: "Pipeline", href: "/app/employer/pipeline", icon: "kanban" },
    { label: "Interviews", href: "/app/employer/interviews", icon: "calendar" },
    { label: "AI Intelligence", href: "/app/intelligence", icon: "sparkles" },
    { label: "Candidates", href: "/app/candidates", icon: "users" },
    { label: "Outreach", href: "/app/outreach", icon: "megaphone" },
    { label: "Notifications", href: "/app/notifications", icon: "bell" },
  ] },
];

const consultant: NavSection[] = [
  { items: [
    { label: "Overview", href: "/app", icon: "layout-dashboard" },
    { label: "Open requirements", href: "/app/employer/jobs", icon: "briefcase" },
    { label: "AI Intelligence", href: "/app/intelligence", icon: "sparkles" },
    { label: "Sourcing requests", href: "/app/sourcing", icon: "inbox" },
    { label: "Outreach", href: "/app/outreach", icon: "megaphone" },
    { label: "Consultancy", href: "/app/organisation", icon: "building-2" },
    { label: "Billing", href: "/app/billing", icon: "wallet" },
    { label: "Notifications", href: "/app/notifications", icon: "bell" },
  ] },
];

const placement: NavSection[] = [
  { items: [
    { label: "Overview", href: "/app", icon: "layout-dashboard" },
    { label: "Students", href: "/app/students", icon: "graduation-cap" },
    { label: "Opportunities", href: "/app/jobs", icon: "briefcase" },
    { label: "Institution", href: "/app/organisation", icon: "building-2" },
    { label: "Notifications", href: "/app/notifications", icon: "bell" },
  ] },
];

const admin: NavSection[] = [
  { items: [
    { label: "Overview", href: "/app", icon: "layout-dashboard" },
    { label: "Users", href: "/app/admin/users", icon: "users" },
    { label: "Organisations", href: "/app/admin/organisations", icon: "building-2" },
    { label: "Jobs", href: "/app/employer/jobs", icon: "briefcase" },
    { label: "AI Intelligence", href: "/app/intelligence", icon: "sparkles" },
    { label: "Workforce intelligence", href: "/app/workforce", icon: "chart-line" },
  ] },
  { title: "Governance", items: [
    { label: "Audit trail", href: "/app/admin/audit", icon: "scroll-text" },
    { label: "Data pipelines", href: "/app/admin/pipelines", icon: "workflow" },
    { label: "AI operations", href: "/app/admin/ai-operations", icon: "activity" },
    { label: "Hackathon database", href: "/app/admin/hackathon-db", icon: "database" },
    { label: "Reference data", href: "/app/admin/master-data", icon: "database" },
    { label: "Restrictions", href: "/app/admin/restrictions", icon: "ban" },
  ] },
];

// Money is managed by super administrators only (billing:manage_all), so only they see Plans.
const superAdmin: NavSection[] = admin.map((sec) =>
  sec.title === "Governance" ? { ...sec, items: [...sec.items.slice(0, 3), { label: "Plans", href: "/app/admin/billing", icon: "wallet" }, ...sec.items.slice(3)] } : sec,
);

// Every signed-in role can open the architecture explorer.
const explore: NavSection = { title: "Explore", items: [{ label: "Behind the Magic", href: "/app/behind-the-magic", icon: "cog" }] };
const withExplore = (sections: NavSection[]): NavSection[] => [...sections, explore];

export const NAV: Record<Role, NavSection[]> = {
  super_admin: withExplore(superAdmin),
  admin: withExplore(admin),
  account_admin: withExplore(employer),
  employer: withExplore(employer),
  recruiter: withExplore(recruiter),
  consultant: withExplore(consultant),
  placement_officer: withExplore(placement),
  candidate: withExplore(candidate),
  guest: withExplore([{ items: [{ label: "Browse jobs", href: "/app/jobs", icon: "search" }] }]),
};
