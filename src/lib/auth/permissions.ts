/**
 * Single source of truth for role → permission mapping.
 * The seed mirrors this into role / permission / role_permission so admins can audit it,
 * but authorisation decisions are always made server-side from this map plus data-scope policies.
 */
export const PERMISSIONS = {
  // master data
  "master_data:read": "Read reference data",
  "master_data:manage": "Create, edit and deactivate reference data",
  // candidate
  "candidate:own_profile": "Manage own candidate profile, resumes and privacy",
  "candidate:apply": "Apply to published jobs",
  "candidate:block": "Block employers, recruiters and consultants",
  "candidate:search": "Search candidate profiles (subject to blocks and visibility)",
  "candidate:contact": "Contact candidates who allow it",
  "candidate:download": "Download candidate profiles (consumes credits)",
  // jobs
  "job:read_published": "Browse published jobs",
  "job:create": "Create job requirements for own organisation",
  "job:manage_org": "Edit, publish and close own organisation's jobs",
  "job:assign_recruiter": "Assign recruiters within own organisation",
  "job:work_assigned": "Work on job requirements assigned to self",
  "job:work_consultant_open": "Work on job requirements open to consultants",
  // applications
  "application:manage": "Move applications through the pipeline",
  "application:shortlist": "Add candidates to a job shortlist",
  "interview:manage": "Schedule interviews and record feedback",
  "offer:manage": "Create and manage offers",
  // sourcing
  "sourcing:request": "Send sourcing requests to consultants",
  "sourcing:respond": "Accept or decline sourcing requests",
  "outreach:send": "Send bulk outreach batches",
  // organisation
  "organisation:manage_own": "Manage own organisation profile, locations and members",
  "organisation:manage_all": "Manage all organisations and verification",
  // institution
  "institution:manage_students": "View and manage the institution's students",
  // billing
  "billing:manage_own": "Manage own subscription, wallet and payments",
  "billing:manage_all": "Manage plans, refunds and all billing",
  // admin
  "user:manage": "Manage users, roles and account status",
  "audit:read": "Read the audit trail",
  "restriction:manage": "Impose and lift account restrictions",
  "licence:manage": "Manage licences, seats and devices",
  "analytics:platform": "View platform-wide analytics",
  "analytics:organisation": "View own organisation analytics",
  // community & support
  "community:post": "Post and react in the community",
  "support:raise": "Raise support tickets",
  "support:manage": "Handle support tickets",
  "gig:post": "Post gig requests",
  "gig:work": "Offer services and apply to gigs",
} as const;

export type Permission = keyof typeof PERMISSIONS;

export type Role =
  | "super_admin"
  | "admin"
  | "account_admin"
  | "guest"
  | "candidate"
  | "employer"
  | "recruiter"
  | "consultant"
  | "placement_officer";

const ALL = Object.keys(PERMISSIONS) as Permission[];

const COMMON: Permission[] = ["master_data:read", "job:read_published", "community:post", "support:raise"];

export const ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  super_admin: ALL,
  admin: ALL.filter((p) => p !== "billing:manage_all" && p !== "licence:manage"),
  account_admin: [
    ...COMMON,
    "organisation:manage_own",
    "job:create",
    "job:manage_org",
    "job:assign_recruiter",
    "billing:manage_own",
    "licence:manage",
    "analytics:organisation",
    "candidate:search",
    "sourcing:request",
  ],
  guest: ["master_data:read", "job:read_published"],
  candidate: [...COMMON, "candidate:own_profile", "candidate:apply", "candidate:block", "billing:manage_own", "gig:work"],
  employer: [
    ...COMMON,
    "job:create",
    "job:manage_org",
    "job:assign_recruiter",
    "candidate:search",
    "candidate:contact",
    "candidate:download",
    "application:manage",
    "application:shortlist",
    "interview:manage",
    "offer:manage",
    "sourcing:request",
    "outreach:send",
    "billing:manage_own",
    "analytics:organisation",
    "organisation:manage_own",
    "gig:post",
  ],
  recruiter: [
    ...COMMON,
    "job:work_assigned",
    "candidate:search",
    "candidate:contact",
    "application:manage",
    "application:shortlist",
    "interview:manage",
    "outreach:send",
  ],
  consultant: [
    ...COMMON,
    "job:work_consultant_open",
    "candidate:search",
    "candidate:contact",
    "application:shortlist",
    "sourcing:respond",
    "outreach:send",
    "billing:manage_own",
    "gig:work",
  ],
  placement_officer: [...COMMON, "institution:manage_students", "analytics:organisation"],
};

export function hasPermission(role: Role, permission: Permission) {
  return ROLE_PERMISSIONS[role].includes(permission);
}

export const ROLE_LABELS: Record<Role, string> = {
  super_admin: "Super Admin",
  admin: "Admin",
  account_admin: "Account Admin",
  guest: "Guest",
  candidate: "Candidate",
  employer: "Employer",
  recruiter: "Recruiter",
  consultant: "Consultant",
  placement_officer: "Placement Officer",
};
