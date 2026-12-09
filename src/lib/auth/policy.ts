import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { forbidden, notFound } from "@/lib/api/errors";
import type { SessionUser } from "./session";

/**
 * Data-scope policies. Every query that touches jobs or candidate profiles on behalf of a
 * non-owner MUST go through these helpers: hiding a button is never the access control.
 * Out-of-scope records return 404 (not 403) so their existence is not disclosed.
 */

const NOTHING = { id: "00000000-0000-0000-0000-000000000000" } as const;
const isPlatformAdmin = (u: SessionUser) => u.role === "super_admin" || u.role === "admin";

/** Jobs a user may manage or work on (not the public job board). */
export function workableJobsWhere(user: SessionUser): Prisma.JobRequirementWhereInput {
  const live = { deletedAt: null };
  if (isPlatformAdmin(user)) return live;
  switch (user.role) {
    case "employer":
    case "account_admin":
      return user.organisationId ? { ...live, organisationId: user.organisationId } : NOTHING;
    case "recruiter":
      // Own company AND explicitly assigned. Both conditions are required.
      return user.organisationId
        ? { ...live, organisationId: user.organisationId, assignments: { some: { recruiterId: user.id } } }
        : NOTHING;
    case "consultant":
      return { ...live, isOpenToConsultants: true, status: { in: ["published", "paused"] } };
    default:
      return NOTHING;
  }
}

/** Only the owning organisation (or platform admin) may edit, publish or close a job. */
export function manageableJobsWhere(user: SessionUser): Prisma.JobRequirementWhereInput {
  if (isPlatformAdmin(user)) return { deletedAt: null };
  if ((user.role === "employer" || user.role === "account_admin") && user.organisationId) {
    return { deletedAt: null, organisationId: user.organisationId };
  }
  return NOTHING;
}

export async function getWorkableJobOrThrow(user: SessionUser, jobId: string) {
  const job = await db.jobRequirement.findFirst({ where: { AND: [{ id: jobId }, workableJobsWhere(user)] } });
  if (!job) {
    await audit({ actor: user, action: "job.access_denied", entityType: "job_requirement", entityId: jobId, outcome: "denied" });
    throw notFound("Job requirement");
  }
  return job;
}

export async function getManageableJobOrThrow(user: SessionUser, jobId: string) {
  const job = await db.jobRequirement.findFirst({ where: { AND: [{ id: jobId }, manageableJobsWhere(user)] } });
  if (!job) throw notFound("Job requirement");
  return job;
}

/** Excludes candidates who have blocked this viewer or the viewer's organisation. */
export function notBlockedBy(user: SessionUser): Prisma.CandidateProfileWhereInput {
  const or: Prisma.CandidateBlockWhereInput[] = [{ blockedUserId: user.id }];
  if (user.organisationId) or.push({ blockedOrgId: user.organisationId });
  return { blocks: { none: { OR: or } } };
}

/** Profiles a viewer may discover in search. */
export function searchableCandidatesWhere(user: SessionUser): Prisma.CandidateProfileWhereInput {
  if (isPlatformAdmin(user)) return {};
  if (user.role === "placement_officer") {
    return user.organisationId ? { institutionId: user.organisationId } : NOTHING;
  }
  if (!["employer", "account_admin", "recruiter", "consultant"].includes(user.role)) return NOTHING;
  return {
    AND: [
      notBlockedBy(user),
      // "employers_only" profiles are hidden from third-party consultancies.
      user.role === "consultant" ? { visibility: "public" } : { visibility: { not: "private" } },
      { user: { status: "active", deletedAt: null } },
    ],
  };
}

/**
 * Candidates who applied through an application the viewer may work. Reuses
 * workableApplicationsWhere, so a consultancy only gets candidates it submitted itself, never
 * direct applicants, and blocks are respected.
 */
function appliedThroughWorkableApplication(user: SessionUser): Prisma.CandidateProfileWhereInput {
  return { applications: { some: workableApplicationsWhere(user) } };
}

/** Candidate profiles a viewer may open: their own, searchable ones, and applicants they may work. */
export function viewableCandidatesWhere(user: SessionUser): Prisma.CandidateProfileWhereInput {
  if (isPlatformAdmin(user)) return {};
  return {
    OR: [
      ...(user.candidateProfileId ? [{ id: user.candidateProfileId }] : []),
      searchableCandidatesWhere(user),
      appliedThroughWorkableApplication(user),
    ],
  };
}

/**
 * Whether the viewer may open a candidate profile. Applicants to the viewer's workable jobs
 * are visible even if their profile is not searchable — but a block always wins.
 */
export async function assertCanViewCandidate(user: SessionUser, candidateProfileId: string) {
  if (user.candidateProfileId === candidateProfileId || isPlatformAdmin(user)) return;

  const blocked = await db.candidateBlock.findFirst({
    where: {
      candidateProfileId,
      OR: [{ blockedUserId: user.id }, ...(user.organisationId ? [{ blockedOrgId: user.organisationId }] : [])],
    },
    select: { id: true },
  });
  if (blocked) {
    await audit({ actor: user, action: "candidate.view_blocked", entityType: "candidate_profile", entityId: candidateProfileId, outcome: "denied" });
    throw notFound("Candidate");
  }

  const visible = await db.candidateProfile.findFirst({
    where: { AND: [{ id: candidateProfileId }, viewableCandidatesWhere(user)] },
    select: { id: true },
  });
  if (!visible) throw notFound("Candidate");
}

/** Recruiters/consultants may contact a candidate only if the candidate allows it or applied to their job. */
export async function assertCanContactCandidate(user: SessionUser, candidateProfileId: string) {
  await assertCanViewCandidate(user, candidateProfileId);
  if (isPlatformAdmin(user)) return;
  const allowed = await db.candidateProfile.findFirst({
    where: {
      id: candidateProfileId,
      OR: [
        { showContactToRecruiters: true },
        appliedThroughWorkableApplication(user),
      ],
    },
    select: { id: true },
  });
  if (!allowed) throw forbidden("This candidate has not enabled contact from recruiters.");
}

/** Applications visible to a pipeline user: scoped through the job, minus blocked candidates. */
export function workableApplicationsWhere(user: SessionUser): Prisma.ApplicationWhereInput {
  if (isPlatformAdmin(user)) return {};
  const base: Prisma.ApplicationWhereInput = { jobRequirement: workableJobsWhere(user), candidateProfile: notBlockedBy(user) };
  if (user.role === "consultant") {
    // A consultancy sees only the candidates it submitted. People who applied to the employer
    // directly (whatever their visibility setting) are never shown to consultancies.
    if (!user.organisationId) return { id: NOTHING.id };
    return { ...base, sourcedBy: { memberships: { some: { organisationId: user.organisationId, isActive: true } } } };
  }
  return base;
}
