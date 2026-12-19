import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { assessmentSubmitSchema } from "@/lib/validation/recruitment";
import { submitAssessment } from "@/server/assessments";

/** Submit answers; the score is worked out on the server. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("candidate:own_profile");
  const { id } = await ctx.params;
  return created(await submitAssessment(user, id, await parseJson(req, assessmentSubmitSchema)));
});
