import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import { assertCanContactCandidate, assertCanViewCandidate, searchableCandidatesWhere } from "@/lib/auth/policy";
import type { SessionUser } from "@/lib/auth/session";
import { notify } from "./notify";

const DAY = 86_400_000;
/** A repeat download by the same company within this window consumes nothing (docket BR-025). */
export const FREE_REDOWNLOAD_DAYS = 30;
export const PAGE_SIZE = 20;

export type CandidateSearch = { q?: string; cityId?: string; skillId?: string; minYears?: number; maxYears?: number; openToWork?: boolean; page?: number };

/** Search candidate profiles through the policy: visibility, blocks and account status always apply. */
export async function searchCandidates(user: SessionUser, s: CandidateSearch) {
  if (!hasPermission(user.role, "candidate:search")) throw forbidden();
  const and: Prisma.CandidateProfileWhereInput[] = [searchableCandidatesWhere(user)];
  const q = s.q?.trim().slice(0, 100);
  if (q) {
    and.push({
      OR: [
        { headline: { contains: q, mode: "insensitive" } },
        { summary: { contains: q, mode: "insensitive" } },
        { user: { fullName: { contains: q, mode: "insensitive" } } },
        { skills: { some: { skill: { name: { contains: q, mode: "insensitive" } } } } },
        { experiences: { some: { title: { contains: q, mode: "insensitive" } } } },
      ],
    });
  }
  if (s.cityId) and.push({ cityId: s.cityId });
  if (s.skillId) and.push({ skills: { some: { skillId: s.skillId } } });
  if (s.minYears !== undefined) and.push({ totalExperienceMonths: { gte: s.minYears * 12 } });
  if (s.maxYears !== undefined) and.push({ totalExperienceMonths: { lte: s.maxYears * 12 + 11 } });
  if (s.openToWork) and.push({ openToWork: true });
  const where = { AND: and };
  const page = Math.max(1, Math.min(s.page ?? 1, 500));
  const [total, rows] = await Promise.all([
    db.candidateProfile.count({ where }),
    db.candidateProfile.findMany({
      where,
      orderBy: [{ completionScore: "desc" }, { updatedAt: "desc" }],
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true, headline: true, totalExperienceMonths: true, openToWork: true, noticePeriodDays: true, updatedAt: true,
        city: { select: { name: true } },
        user: { select: { fullName: true } },
        skills: { orderBy: { proficiency: "desc" }, take: 6, select: { skill: { select: { name: true } } } },
      },
    }),
  ]);
  return { total, page, pages: Math.max(1, Math.ceil(total / PAGE_SIZE)), rows };
}

/**
 * Opens a candidate profile for a non-owner and records the view. Contact details are included only
 * when the candidate allows contact (or applied to the viewer's job), never for other viewers.
 */
export async function viewCandidate(user: SessionUser, candidateProfileId: string, context: "search" | "application" | "sourcing" = "search") {
  await assertCanViewCandidate(user, candidateProfileId);
  const profile = await db.candidateProfile.findUniqueOrThrow({
    where: { id: candidateProfileId },
    select: {
      id: true, headline: true, summary: true, totalExperienceMonths: true, openToWork: true, noticePeriodDays: true, expectedSalary: true, visibility: true,
      city: { select: { name: true } },
      user: { select: { fullName: true, email: true, phone: true } },
      skills: { orderBy: { proficiency: "desc" }, select: { proficiency: true, skill: { select: { name: true } } } },
      experiences: { orderBy: { startDate: "desc" }, select: { id: true, companyName: true, title: true, location: true, startDate: true, endDate: true, isCurrent: true, description: true } },
      educations: { orderBy: { startDate: "desc" }, select: { id: true, institutionName: true, fieldOfStudy: true, startDate: true, endDate: true, isCurrent: true, grade: true, qualification: { select: { name: true } } } },
    },
  });
  let canContact = false;
  try {
    await assertCanContactCandidate(user, candidateProfileId);
    canContact = true;
  } catch {
    canContact = false;
  }
  const own = user.candidateProfileId === candidateProfileId;
  if (!own) {
    await db.profileView.create({ data: { candidateProfileId, viewerUserId: user.id, context } });
  }
  const { user: account, expectedSalary, ...rest } = profile;
  return {
    ...rest,
    fullName: account.fullName,
    // Salary expectations and contact details are shared only with viewers the candidate allows.
    expectedSalary: canContact ? expectedSalary : null,
    contact: canContact ? { email: account.email, phone: account.phone } : null,
    canContact,
    canDownload: canContact && hasPermission(user.role, "candidate:download"),
  };
}

/** The latest download of this profile by the viewer's company (or the viewer, without one) in the free window. */
async function recentDownload(user: SessionUser, candidateProfileId: string) {
  return db.profileDownload.findFirst({
    where: {
      candidateProfileId,
      createdAt: { gte: new Date(Date.now() - FREE_REDOWNLOAD_DAYS * DAY) },
      downloadedBy: user.organisationId ? { memberships: { some: { organisationId: user.organisationId } } } : { id: user.id },
    },
    orderBy: { createdAt: "desc" },
    select: { id: true, createdAt: true },
  });
}

/**
 * Records a profile download. One download uses one credit from the plan's profile_downloads allowance;
 * the same company downloading the same profile again within 30 days uses none. The candidate is told.
 * Credits are counted, not charged: a price per download is [CONFIRM: price per profile download].
 */
export async function downloadCandidate(user: SessionUser, candidateProfileId: string) {
  if (!hasPermission(user.role, "candidate:download")) throw forbidden();
  await assertCanContactCandidate(user, candidateProfileId);
  const repeat = await recentDownload(user, candidateProfileId);
  const row = await db.$transaction(async (tx) => {
    const d = await tx.profileDownload.create({ data: { candidateProfileId, downloadedById: user.id, creditsConsumed: repeat ? 0 : 1 }, select: { id: true, creditsConsumed: true } });
    if (!repeat) {
      const owner = await tx.candidateProfile.findUniqueOrThrow({ where: { id: candidateProfileId }, select: { userId: true } });
      const org = user.organisationId ? await tx.organisation.findUnique({ where: { id: user.organisationId }, select: { name: true } }) : null;
      await notify(tx, { userIds: [owner.userId], type: "profile.downloaded", title: "Your profile was downloaded", body: `${org?.name ?? "A recruiter on Talentra"} downloaded your profile and contact details.`, link: "/app/privacy" });
    }
    await audit({ actor: user, action: "candidate.downloaded", entityType: "candidate_profile", entityId: candidateProfileId, metadata: { creditsConsumed: d.creditsConsumed } }, tx);
    return d;
  });
  return { id: row.id, creditsConsumed: row.creditsConsumed };
}

/** Whether the viewer's company holds a current download of the profile (gates the printable copy). */
export async function assertHasDownload(user: SessionUser, candidateProfileId: string) {
  if (!(await recentDownload(user, candidateProfileId))) throw new ApiError("FORBIDDEN", "Download the profile first.");
}

/** How many profile views a candidate had in the last 30 days, and by how many distinct people. */
export async function profileViewStats(candidateProfileId: string) {
  const since = new Date(Date.now() - 30 * DAY);
  const [views, viewers] = await Promise.all([
    db.profileView.count({ where: { candidateProfileId, viewedAt: { gte: since } } }),
    db.profileView.groupBy({ by: ["viewerUserId"], where: { candidateProfileId, viewedAt: { gte: since } } }).then((g) => g.length),
  ]);
  return { views, viewers };
}
