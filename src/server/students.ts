import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { publicJobsWhere } from "./jobs";
import { notify } from "./notify";

export type StudentFilter = { q?: string; year?: number; placement?: "placed" | "active" | "none" };

function institutionOf(user: SessionUser) {
  if (!hasPermission(user.role, "institution:manage_students")) throw forbidden();
  if (user.role === "placement_officer") {
    if (!user.organisationId) throw forbidden("You are not linked to an institution.");
    return user.organisationId;
  }
  return null; // platform administrators see every institution's students
}

/** The placement officer's own students: candidates who linked themselves to the institution. */
export async function listStudents(user: SessionUser, f: StudentFilter) {
  const institutionId = institutionOf(user);
  const and: Prisma.CandidateProfileWhereInput[] = [institutionId ? { institutionId } : { institutionId: { not: null } }, { user: { deletedAt: null } }];
  const q = f.q?.trim().slice(0, 100);
  if (q) and.push({ OR: [{ user: { fullName: { contains: q, mode: "insensitive" } } }, { enrolmentNumber: { contains: q, mode: "insensitive" } }, { headline: { contains: q, mode: "insensitive" } }] });
  if (f.year) and.push({ graduationYear: f.year });
  if (f.placement === "placed") and.push({ applications: { some: { status: "joined" } } });
  if (f.placement === "active") and.push({ applications: { some: { status: { in: ["applied", "shortlisted", "interview", "offered"] } } }, NOT: { applications: { some: { status: "joined" } } } });
  if (f.placement === "none") and.push({ applications: { none: {} } });
  const where = { AND: and };
  const scope = institutionId ? { institutionId } : { institutionId: { not: null } };
  const [rows, total, placed, withApps, years] = await Promise.all([
    db.candidateProfile.findMany({
      where,
      orderBy: [{ graduationYear: "asc" }, { user: { fullName: "asc" } }],
      take: 500,
      select: {
        id: true, enrolmentNumber: true, graduationYear: true, completionScore: true, headline: true,
        user: { select: { id: true, fullName: true } },
        applications: { orderBy: { statusChangedAt: "desc" }, select: { status: true } },
      },
    }),
    db.candidateProfile.count({ where: scope }),
    db.candidateProfile.count({ where: { ...scope, applications: { some: { status: "joined" } } } }),
    db.candidateProfile.count({ where: { ...scope, applications: { some: {} } } }),
    db.candidateProfile.groupBy({ by: ["graduationYear"], where: scope, orderBy: { graduationYear: "asc" } }),
  ]);
  return {
    stats: { total, placed, withApps },
    years: years.map((y) => y.graduationYear).filter((y): y is number => y !== null),
    rows: rows.map((r) => ({
      id: r.id, userId: r.user.id, name: r.user.fullName, enrolmentNumber: r.enrolmentNumber, graduationYear: r.graduationYear, completionScore: r.completionScore, headline: r.headline,
      applications: r.applications.length,
      placed: r.applications.some((a) => a.status === "joined"),
      active: r.applications.filter((a) => ["applied", "shortlisted", "interview", "offered"].includes(a.status)).length,
    })),
  };
}

/** Tells chosen students about a published job, in the app. Only the officer's own students can be reached. */
export async function recommendJob(user: SessionUser, input: { jobId: string; studentIds: string[]; note?: string }) {
  const institutionId = institutionOf(user);
  const ids = [...new Set(input.studentIds)];
  if (ids.length === 0 || ids.length > 500) throw new ApiError("VALIDATION_FAILED", "Choose between 1 and 500 students", [{ path: "studentIds", message: "Out of range" }]);
  return db.$transaction(async (tx) => {
    const job = await tx.jobRequirement.findFirst({ where: { AND: [{ id: input.jobId }, publicJobsWhere()] }, select: { id: true, title: true, slug: true, organisation: { select: { name: true } } } });
    if (!job) throw notFound("Job");
    const students = await tx.candidateProfile.findMany({ where: { id: { in: ids }, ...(institutionId ? { institutionId } : { institutionId: { not: null } }) }, select: { userId: true } });
    if (students.length !== ids.length) throw notFound("Student");
    await notify(tx, {
      userIds: students.map((s) => s.userId),
      type: "placement.job_recommended",
      title: `Your placement cell recommends: ${job.title}`,
      body: `${job.organisation.name}${input.note ? `. ${input.note}` : ""}`,
      link: `/app/jobs/${job.slug}`,
    });
    await audit({ actor: user, action: "placement.job_recommended", entityType: "job_requirement", entityId: job.id, metadata: { students: students.length } }, tx);
    return { sent: students.length };
  });
}

/** Removes a student wrongly linked to the institution. The student is told and can link again. */
export async function unlinkStudent(user: SessionUser, candidateProfileId: string) {
  const institutionId = institutionOf(user);
  return db.$transaction(async (tx) => {
    const s = await tx.candidateProfile.findFirst({ where: { id: candidateProfileId, ...(institutionId ? { institutionId } : { institutionId: { not: null } }) }, select: { id: true, userId: true, institution: { select: { name: true } } } });
    if (!s) throw notFound("Student");
    await tx.candidateProfile.update({ where: { id: s.id }, data: { institutionId: null, enrolmentNumber: null } });
    await notify(tx, { userIds: [s.userId], type: "placement.unlinked", title: "Removed from a placement cell", body: `${s.institution?.name ?? "Your institution"} removed the link to your profile. You can link again from My profile.`, link: "/app/profile" });
    await audit({ actor: user, action: "placement.student_unlinked", entityType: "candidate_profile", entityId: s.id }, tx);
    return { id: s.id };
  });
}

// ----------------------------------------------------------------------------- candidate's side

export async function institutionOptions() {
  return db.organisation.findMany({ where: { type: "institution", verificationStatus: "verified", deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

/**
 * A candidate links their own profile to an institution's placement cell (their consent to share the
 * profile and applications with its placement officers), or removes the link.
 */
export async function setOwnInstitution(user: SessionUser, input: { institutionId: string | null; enrolmentNumber?: string; graduationYear?: number }) {
  if (!user.candidateProfileId) throw forbidden("Only candidates link to a placement cell.");
  return db.$transaction(async (tx) => {
    if (input.institutionId) {
      const inst = await tx.organisation.findFirst({ where: { id: input.institutionId, type: "institution", verificationStatus: "verified", deletedAt: null }, select: { id: true, name: true } });
      if (!inst) throw new ApiError("VALIDATION_FAILED", "Choose a verified institution", [{ path: "institutionId", message: "Not available" }]);
      await tx.candidateProfile.update({ where: { id: user.candidateProfileId! }, data: { institutionId: inst.id, enrolmentNumber: input.enrolmentNumber ?? null, graduationYear: input.graduationYear ?? null } });
      const officers = await tx.organisationMember.findMany({ where: { organisationId: inst.id, isActive: true, memberRole: "placement_officer" }, select: { userId: true } });
      await notify(tx, { userIds: officers.map((o) => o.userId), type: "placement.student_linked", title: "A student joined your placement cell", body: `${user.fullName} linked their profile.`, link: "/app/students" });
    } else {
      await tx.candidateProfile.update({ where: { id: user.candidateProfileId! }, data: { institutionId: null, enrolmentNumber: null, graduationYear: null } });
    }
    await audit({ actor: user, action: input.institutionId ? "placement.linked" : "placement.unlinked_self", entityType: "candidate_profile", entityId: user.candidateProfileId!, metadata: { institutionId: input.institutionId } }, tx);
    return { institutionId: input.institutionId };
  });
}
