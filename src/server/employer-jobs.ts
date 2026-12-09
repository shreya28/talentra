import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden } from "@/lib/api/errors";
import { getManageableJobOrThrow } from "@/lib/auth/policy";
import type { SessionUser } from "@/lib/auth/session";
import type { JobUpsertInput } from "@/lib/validation/jobs";
import { uniqueSlug } from "@/lib/slug";

export async function createJob(user: SessionUser, input: JobUpsertInput) {
  if (!user.organisationId) throw forbidden("Join an organisation before posting jobs.");
  const organisationId = user.organisationId;

  return db.$transaction(async (tx) => {
    const org = await tx.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { status: true } });
    if (org.status !== "active") throw forbidden("Your organisation is not active.");

    // Validate referenced lookups exist and are active (prevents dangling or deactivated values).
    const [emp, work, skills] = await Promise.all([
      tx.employmentType.findFirst({ where: { id: input.employmentTypeId, isActive: true }, select: { id: true } }),
      tx.workType.findFirst({ where: { id: input.workTypeId, isActive: true }, select: { id: true } }),
      tx.skill.count({ where: { id: { in: input.skillIds }, isActive: true } }),
    ]);
    const issues = [];
    if (!emp) issues.push({ path: "employmentTypeId", message: "Choose a valid employment type" });
    if (!work) issues.push({ path: "workTypeId", message: "Choose a valid work type" });
    if (skills !== new Set(input.skillIds).size) issues.push({ path: "skillIds", message: "One or more skills are invalid" });
    if (issues.length) throw new ApiError("VALIDATION_FAILED", "Some fields need attention", issues);

    const job = await tx.jobRequirement.create({
      data: {
        organisationId,
        createdById: user.id,
        title: input.title,
        slug: uniqueSlug(input.title),
        description: input.description,
        responsibilities: input.responsibilities,
        jobRoleId: input.jobRoleId,
        employmentTypeId: input.employmentTypeId,
        workTypeId: input.workTypeId,
        cityId: input.cityId,
        positions: input.positions,
        experienceMinMonths: input.experienceMinYears * 12,
        experienceMaxMonths: input.experienceMaxYears !== undefined ? input.experienceMaxYears * 12 : null,
        salaryMin: input.salaryMin?.toFixed(2),
        salaryMax: input.salaryMax?.toFixed(2),
        currencyCode: input.currencyCode,
        isSalaryVisible: input.isSalaryVisible,
        isOpenToConsultants: input.isOpenToConsultants,
        status: "draft",
        skills: { create: [...new Set(input.skillIds)].map((skillId, i) => ({ skillId, isMandatory: i < 3 })) },
        questions: { create: input.questions.map((q, i) => ({ ...q, options: q.options ?? undefined, sortOrder: i })) },
      },
      select: { id: true, slug: true, status: true },
    });
    await audit({ actor: user, action: "job.created", entityType: "job_requirement", entityId: job.id }, tx);
    // Jobs start as drafts; expiry is set when published (POST …/state with action "publish").
    return job;
  });
}

type JobAction = "publish" | "pause" | "close" | "reopen";

const ALLOWED: Record<JobAction, readonly string[]> = {
  publish: ["draft", "paused", "expired"],
  pause: ["published"],
  close: ["draft", "published", "paused", "expired"],
  reopen: ["closed"],
};

export async function changeJobState(user: SessionUser, jobId: string, action: JobAction, expiresInDays = 60) {
  const job = await getManageableJobOrThrow(user, jobId);
  if (!ALLOWED[action].includes(job.status)) {
    throw new ApiError("INVALID_TRANSITION", `A ${job.status} job can't be ${action === "reopen" ? "reopened" : `${action}${action.endsWith("e") ? "d" : "ed"}`}.`);
  }
  const now = new Date();
  const data =
    action === "publish"
      ? { status: "published" as const, publishedAt: job.publishedAt ?? now, expiresAt: new Date(now.getTime() + expiresInDays * 86400_000), closedAt: null }
      : action === "pause"
        ? { status: "paused" as const }
        : action === "close"
          ? { status: "closed" as const, closedAt: now }
          : { status: "draft" as const, closedAt: null };

  const updated = await db.$transaction(async (tx) => {
    const res = await tx.jobRequirement.updateMany({ where: { id: job.id, status: job.status }, data });
    if (res.count !== 1) throw new ApiError("CONFLICT", "This job was changed by someone else. Refresh and try again.");
    await audit({ actor: user, action: `job.${action}`, entityType: "job_requirement", entityId: job.id, metadata: { from: job.status, to: data.status } }, tx);
    return tx.jobRequirement.findUniqueOrThrow({ where: { id: job.id }, select: { id: true, status: true, publishedAt: true, expiresAt: true } });
  });
  return updated;
}
