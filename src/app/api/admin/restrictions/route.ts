import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { restrictionSchema } from "@/lib/validation/recruitment";
import { imposeRestriction } from "@/server/restrictions";

/** Restrict a user account or an organisation. */
export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("restriction:manage");
  return created(await imposeRestriction(user, await parseJson(req, restrictionSchema)));
});
