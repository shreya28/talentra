import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { changeJobState } from "@/server/employer-jobs";

const body = z.object({
  action: z.enum(["publish", "pause", "close", "reopen"]),
  expiresInDays: z.number().int().min(7).max(180).optional(),
});

/** Publish, pause, close or reopen a job owned by the caller's organisation. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("job:manage_org");
  const { id } = await ctx.params;
  const { action, expiresInDays } = await parseJson(req, body);
  return ok(await changeJobState(user, id, action, expiresInDays));
});
