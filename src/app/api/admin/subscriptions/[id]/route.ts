import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { cancelSubscription } from "@/server/billing";

export const DELETE = route<{ id: string }>(async (_req, ctx) => {
  const user = await requirePermission("billing:manage_all");
  return ok(await cancelSubscription(user, (await ctx.params).id));
});
