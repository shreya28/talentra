import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { subscriptionStartSchema } from "@/lib/validation/billing";
import { startSubscription } from "@/server/billing";

/** Starts a subscription for the organisation, cancelling its current one. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("billing:manage_all");
  return created(await startSubscription(user, (await ctx.params).id, await parseJson(req, subscriptionStartSchema)));
});
