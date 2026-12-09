import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { forbidden, notFound } from "@/lib/api/errors";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { publicJobsWhere } from "@/server/jobs";

async function candidate() {
  const user = await requireUser();
  if (!user.candidateProfileId) throw forbidden("Only candidates can save jobs.");
  return user.candidateProfileId;
}

export const PUT = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const candidateProfileId = await candidate();
  const { id } = await ctx.params;
  const job = await db.jobRequirement.findFirst({ where: { AND: [{ id }, publicJobsWhere()] }, select: { id: true } });
  if (!job) throw notFound("Job");
  await db.jobBookmark.upsert({
    where: { candidateProfileId_jobRequirementId: { candidateProfileId, jobRequirementId: id } },
    update: {},
    create: { candidateProfileId, jobRequirementId: id },
  });
  return ok({ saved: true });
});

export const DELETE = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const candidateProfileId = await candidate();
  const { id } = await ctx.params;
  await db.jobBookmark.deleteMany({ where: { candidateProfileId, jobRequirementId: id } });
  return ok({ saved: false });
});
