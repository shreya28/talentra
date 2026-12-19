import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { feedbackSchema } from "@/lib/validation/recruitment";
import { addFeedback } from "@/server/interviews";

/** Record the caller's own feedback on an interview (once per person). */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("interview:manage");
  const { id } = await ctx.params;
  return created(await addFeedback(user, id, await parseJson(req, feedbackSchema)));
});
