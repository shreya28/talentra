import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api/handler";
import { ApiError } from "@/lib/api/errors";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { recomputeCompletion } from "@/server/profile";

const optUuid = z.preprocess((v) => (v === "" || v === null ? undefined : v), z.string().uuid().optional());
const body = z.object({
  fullName: z.string().trim().min(2).max(150),
  phone: z.preprocess((v) => (v === "" ? undefined : v), z.string().trim().regex(/^\+?[0-9 ]{8,16}$/, "Enter a valid phone number").optional()),
  headline: z.string().trim().max(200).optional(),
  summary: z.string().trim().max(3000).optional(),
  cityId: optUuid,
  experienceYears: z.coerce.number().int().min(0).max(50),
  expectedSalary: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().min(0).max(1_000_000_000).optional()),
  noticePeriodDays: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(365).optional()),
  skillIds: z.array(z.string().uuid()).max(30),
});

export const PATCH = route(async (req: NextRequest) => {
  const user = await requirePermission("candidate:own_profile");
  const input = await parseJson(req, body);
  const id = user.candidateProfileId!;
  const skillIds = [...new Set(input.skillIds)];

  const score = await db.$transaction(async (tx) => {
    if (skillIds.length && (await tx.skill.count({ where: { id: { in: skillIds }, isActive: true } })) !== skillIds.length) {
      throw new ApiError("VALIDATION_FAILED", "Some skills are invalid", [{ path: "skillIds", message: "Invalid skill" }]);
    }
    await tx.userAccount.update({ where: { id: user.id }, data: { fullName: input.fullName, phone: input.phone ?? null } });
    await tx.candidateProfile.update({
      where: { id },
      data: {
        headline: input.headline || null,
        summary: input.summary || null,
        cityId: input.cityId ?? null,
        totalExperienceMonths: input.experienceYears * 12,
        expectedSalary: input.expectedSalary !== undefined ? input.expectedSalary.toFixed(2) : null,
        noticePeriodDays: input.noticePeriodDays ?? null,
      },
    });
    // Replace skill set, preserving proficiency for skills that remain.
    await tx.candidateSkill.deleteMany({ where: { candidateProfileId: id, skillId: { notIn: skillIds } } });
    const existing = new Set((await tx.candidateSkill.findMany({ where: { candidateProfileId: id }, select: { skillId: true } })).map((s) => s.skillId));
    const add = skillIds.filter((s) => !existing.has(s));
    if (add.length) await tx.candidateSkill.createMany({ data: add.map((skillId) => ({ candidateProfileId: id, skillId })) });
    await tx.candidateActivity.create({ data: { candidateProfileId: id, type: "profile.updated", description: "Updated profile details" } });
    return recomputeCompletion(tx, id);
  });
  await audit({ actor: user, action: "profile.updated", entityType: "candidate_profile", entityId: id });
  return ok({ completionScore: score });
});
