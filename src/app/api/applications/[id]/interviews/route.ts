import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { interviewCreateSchema } from "@/lib/validation/recruitment";
import { scheduleInterview } from "@/server/interviews";

/** Schedule an interview for a shortlisted (or already interviewing) candidate. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("interview:manage");
  rateLimit(`interview:${user.id}`, 60, 60_000);
  const { id } = await ctx.params;
  return created(await scheduleInterview(user, id, await parseJson(req, interviewCreateSchema)));
});
