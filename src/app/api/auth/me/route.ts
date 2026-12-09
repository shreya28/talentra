import { ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";

export const GET = route(async () => {
  const user = await requireUser();
  const { id, email, fullName, role, organisationId, candidateProfileId } = user; // never expose the session id
  return ok({ id, email, fullName, role, organisationId, candidateProfileId, permissions: ROLE_PERMISSIONS[user.role] });
});
