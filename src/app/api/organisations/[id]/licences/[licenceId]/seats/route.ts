import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { seatSchema } from "@/lib/validation/billing";
import { assignSeat } from "@/server/billing";

export const POST = route<{ id: string; licenceId: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  const { id, licenceId } = await ctx.params;
  return created(await assignSeat(user, id, licenceId, (await parseJson(req, seatSchema)).userId));
});
