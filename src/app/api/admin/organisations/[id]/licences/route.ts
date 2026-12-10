import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { licenceCreateSchema } from "@/lib/validation/billing";
import { createLicence } from "@/server/billing";

export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("billing:manage_all");
  return created(await createLicence(user, (await ctx.params).id, await parseJson(req, licenceCreateSchema)));
});
