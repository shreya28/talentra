import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { liftSchema } from "@/lib/validation/recruitment";
import { liftRestriction } from "@/server/restrictions";

/** Lift a restriction. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("restriction:manage");
  const { id } = await ctx.params;
  return ok(await liftRestriction(user, id, (await parseJson(req, liftSchema)).note));
});
