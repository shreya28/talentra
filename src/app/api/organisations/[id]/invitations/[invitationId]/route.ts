import { ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { revokeInvitation } from "@/server/organisations";

export const DELETE = route<{ id: string; invitationId: string }>(async (_req, ctx) => {
  const user = await requireUser();
  const { id, invitationId } = await ctx.params;
  return ok(await revokeInvitation(user, id, invitationId));
});
