import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { manualPaymentSchema } from "@/lib/validation/billing";
import { recordManualPayment } from "@/server/billing";

/** Records a payment received outside the platform. No online payment gateway is configured. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("billing:manage_all");
  return created(await recordManualPayment(user, (await ctx.params).id, await parseJson(req, manualPaymentSchema)));
});
