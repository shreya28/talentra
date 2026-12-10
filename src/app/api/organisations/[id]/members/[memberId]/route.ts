import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { memberUpdateSchema } from "@/lib/validation/organisations";
import { updateMember } from "@/server/organisations";

/** Change a member's role or title, or remove / restore them. */
export const PATCH = route<{ id: string; memberId: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  const { id, memberId } = await ctx.params;
  return ok(await updateMember(user, id, memberId, await parseJson(req, memberUpdateSchema)));
});
