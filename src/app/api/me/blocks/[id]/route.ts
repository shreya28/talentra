import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";

export const DELETE = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("candidate:block");
  const { id } = await ctx.params;
  const res = await db.candidateBlock.deleteMany({ where: { id, candidateProfileId: user.candidateProfileId! } });
  if (res.count === 0) throw notFound("Block");
  await audit({ actor: user, action: "candidate.unblocked", entityType: "candidate_block", entityId: id });
  return ok({ removed: true });
});
