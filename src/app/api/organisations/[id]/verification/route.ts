import { ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { requestVerification } from "@/server/organisations";

/** Asks the platform to verify the organisation's legal identity. */
export const POST = route<{ id: string }>(async (_req, ctx) => {
  const user = await requireUser();
  return ok(await requestVerification(user, (await ctx.params).id));
});
