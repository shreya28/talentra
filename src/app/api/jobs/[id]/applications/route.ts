import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { applySchema } from "@/lib/validation/jobs";
import { applyToJob } from "@/server/applications";

/** Candidate applies to a published job. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("candidate:apply");
  rateLimit(`apply:${user.id}`, 30, 60 * 60_000);
  const { id } = await ctx.params;
  const input = await parseJson(req, applySchema);
  const app = await applyToJob(user, id, input);
  return created(app);
});
