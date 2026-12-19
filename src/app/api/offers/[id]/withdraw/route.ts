import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { withdrawOffer } from "@/server/offers";

/** Withdraw an open offer; the application closes as Cancelled. */
export const POST = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("offer:manage");
  const { id } = await ctx.params;
  return ok(await withdrawOffer(user, id));
});
