import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { locationSchema } from "@/lib/validation/organisations";
import { saveLocation } from "@/server/organisations";

export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  return created(await saveLocation(user, (await ctx.params).id, await parseJson(req, locationSchema)));
});
