import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { startAssessment } from "@/server/assessments";

/** Start an attempt: questions without answers, and a signed start time. */
export const POST = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("candidate:own_profile");
  rateLimit(`assess:${user.id}`, 20, 60_000);
  const { id } = await ctx.params;
  return ok(await startAssessment(user, id));
});
