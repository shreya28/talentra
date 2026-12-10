import { ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { billingOverview } from "@/server/billing";

/** Subscription, usage, licences and seats, wallet balance and recent payments. */
export const GET = route<{ id: string }>(async (_req, ctx) => {
  const user = await requireUser();
  return ok(await billingOverview(user, (await ctx.params).id));
});
