import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { locationSchema } from "@/lib/validation/organisations";
import { removeLocation, saveLocation } from "@/server/organisations";

type P = { id: string; locationId: string };

export const PATCH = route<P>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  const { id, locationId } = await ctx.params;
  return ok(await saveLocation(user, id, await parseJson(req, locationSchema), locationId));
});

export const DELETE = route<P>(async (_req, ctx) => {
  const user = await requireUser();
  const { id, locationId } = await ctx.params;
  return ok(await removeLocation(user, id, locationId));
});
