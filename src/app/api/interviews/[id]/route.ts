import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { interviewUpdateSchema } from "@/lib/validation/recruitment";
import { updateInterview } from "@/server/interviews";

/** Reschedule an interview, or mark it done, missed or cancelled. */
export const PATCH = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("interview:manage");
  const { id } = await ctx.params;
  return ok(await updateInterview(user, id, await parseJson(req, interviewUpdateSchema)));
});
