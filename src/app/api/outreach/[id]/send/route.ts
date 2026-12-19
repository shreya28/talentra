import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { sendQueuedBatch } from "@/server/sourcing";

/** Send an outreach batch an approved agent run queued. */
export const POST = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("outreach:send");
  const { id } = await ctx.params;
  return ok(await sendQueuedBatch(user, id));
});
