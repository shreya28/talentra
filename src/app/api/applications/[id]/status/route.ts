import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { statusChangeSchema } from "@/lib/validation/jobs";
import { changeApplicationStatus } from "@/server/applications";

/** Move an application to a new status (pipeline users) or withdraw / respond to an offer (candidate). */
export const PATCH = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  rateLimit(`status:${user.id}`, 120, 60_000);
  const { id } = await ctx.params;
  const { status, note } = await parseJson(req, statusChangeSchema);
  return ok(await changeApplicationStatus(user, id, status, note));
});
