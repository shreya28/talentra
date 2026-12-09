import { ok, route } from "@/lib/api/handler";
import { audit } from "@/lib/audit";
import { clearSessionCookie, getSessionUser, revokeSession } from "@/lib/auth/session";

export const POST = route(async () => {
  const user = await getSessionUser();
  if (user) {
    await revokeSession(user.sessionId);
    await audit({ actor: user, action: "session.revoked", entityType: "session", entityId: user.sessionId, metadata: { reason: "sign_out" } });
  }
  await clearSessionCookie();
  return ok({ signedOut: true });
});
