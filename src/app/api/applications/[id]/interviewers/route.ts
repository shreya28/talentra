import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { interviewerOptions } from "@/server/interviews";

/** People who may interview for this application: the hiring company's active members. */
export const GET = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("interview:manage");
  const { id } = await ctx.params;
  return ok(await interviewerOptions(user, id));
});
