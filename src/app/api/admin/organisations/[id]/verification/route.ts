import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { verificationDecisionSchema } from "@/lib/validation/organisations";
import { decideVerification } from "@/server/organisations";

/** Records a person's verification decision. Nothing is checked against a registry automatically. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("organisation:manage_all");
  const { decision, note } = await parseJson(req, verificationDecisionSchema);
  return ok(await decideVerification(user, (await ctx.params).id, decision, note));
});
