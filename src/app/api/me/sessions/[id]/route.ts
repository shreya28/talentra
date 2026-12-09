import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { ApiError, notFound } from "@/lib/api/errors";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/** Revoke one of the caller's own sessions. */
export const DELETE = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  if (id === user.sessionId) throw new ApiError("BAD_REQUEST", "Use Sign out to end your current session.");
  const res = await db.session.updateMany({ where: { id, userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
  if (res.count === 0) throw notFound("Session");
  await audit({ actor: user, action: "session.revoked", entityType: "session", entityId: id, metadata: { by: "self" } });
  return ok({ revoked: true });
});
