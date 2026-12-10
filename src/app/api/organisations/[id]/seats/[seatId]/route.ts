import { ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { releaseSeat } from "@/server/billing";

export const DELETE = route<{ id: string; seatId: string }>(async (_req, ctx) => {
  const user = await requireUser();
  const { id, seatId } = await ctx.params;
  return ok(await releaseSeat(user, id, seatId));
});
