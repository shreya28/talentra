import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { organisationUpdateSchema } from "@/lib/validation/organisations";
import { getOrganisation, updateOrganisation } from "@/server/organisations";

/** Organisation profile, locations, members and (for administrators) open invitations. */
export const GET = route<{ id: string }>(async (_req, ctx) => {
  const user = await requireUser();
  return ok(await getOrganisation(user, (await ctx.params).id));
});

export const PATCH = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  return ok(await updateOrganisation(user, (await ctx.params).id, await parseJson(req, organisationUpdateSchema)));
});
