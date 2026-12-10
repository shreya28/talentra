import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { licenceUpdateSchema } from "@/lib/validation/billing";
import { updateLicence } from "@/server/billing";

export const PATCH = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("billing:manage_all");
  return ok(await updateLicence(user, (await ctx.params).id, await parseJson(req, licenceUpdateSchema)));
});
