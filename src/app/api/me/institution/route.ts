import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { ownInstitutionSchema } from "@/lib/validation/recruitment";
import { setOwnInstitution } from "@/server/students";

/** Link your own profile to an institution's placement cell, or remove the link. */
export const PUT = route(async (req: NextRequest) => {
  const user = await requirePermission("candidate:own_profile");
  return ok(await setOwnInstitution(user, await parseJson(req, ownInstitutionSchema)));
});
