import { ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { googleEnabled } from "@/lib/auth/google";
import { signInMethods } from "@/server/google-auth";

/** The caller's own active sessions, devices, sign-in methods and recent sign-in history. */
export const GET = route(async () => {
  const user = await requireUser();
  const [sessions, devices, logins, methods] = await Promise.all([
    db.session.findMany({
      where: { userId: user.id, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, createdAt: true, lastSeenAt: true, ipAddress: true, device: { select: { label: true } } },
    }),
    db.device.findMany({
      where: { userId: user.id, revokedAt: null },
      orderBy: { lastSeenAt: "desc" },
      select: { id: true, label: true, firstSeenAt: true, lastSeenAt: true },
    }),
    db.loginEvent.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: "desc" },
      take: 10,
      select: { id: true, succeeded: true, reason: true, ipAddress: true, createdAt: true },
    }),
    signInMethods(user.id),
  ]);
  return ok({
    sessions: sessions.map((s) => ({ ...s, current: s.id === user.sessionId })),
    devices,
    logins,
    signInMethods: { ...methods, googleAvailable: googleEnabled() },
  });
});
