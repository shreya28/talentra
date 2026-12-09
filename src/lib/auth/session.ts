import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { db, type Tx } from "@/lib/db";
import { isProd } from "@/lib/env";
import { ApiError, unauthenticated } from "@/lib/api/errors";
import { DEVICE_COOKIE, SESSION_COOKIE, SESSION_TTL_MS, newOpaqueToken, sha256 } from "./tokens";
import { hasPermission, type Permission, type Role } from "./permissions";

const DEFAULT_DEVICE_LIMIT = 5;
const DEFAULT_SESSION_LIMIT = 5;
const TOUCH_INTERVAL_MS = 5 * 60 * 1000;

export type SessionUser = {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  sessionId: string;
  organisationId: string | null;
  candidateProfileId: string | null;
};

type ClientInfo = { ip?: string | null; userAgent?: string | null };

function deviceLabel(ua?: string | null) {
  if (!ua) return "Unknown device";
  const os = /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "Device";
  const browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  return `${browser} on ${os}`;
}

/** Device/session limits come from the user's organisation licence when one applies. */
async function limitsFor(tx: Tx, userId: string) {
  const seat = await tx.licenceSeat.findFirst({
    where: { userId, releasedAt: null, licence: { status: "active", validTo: { gt: new Date() } } },
    select: { licence: { select: { devicesPerUser: true, sessionsPerUser: true } } },
  });
  return {
    devices: seat?.licence.devicesPerUser ?? DEFAULT_DEVICE_LIMIT,
    sessions: seat?.licence.sessionsPerUser ?? DEFAULT_SESSION_LIMIT,
  };
}

/**
 * Creates a session inside a transaction that row-locks the user, so concurrent logins
 * cannot both slip under the device limit.
 */
export async function createSession(userId: string, deviceToken: string | undefined, client: ClientInfo) {
  const token = newOpaqueToken();
  const devToken = deviceToken && deviceToken.length >= 32 ? deviceToken : newOpaqueToken();
  const fingerprintHash = sha256(devToken);

  const session = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM user_account WHERE id = ${userId}::uuid FOR UPDATE`;
    const limits = await limitsFor(tx, userId);

    let device = await tx.device.findUnique({ where: { userId_fingerprintHash: { userId, fingerprintHash } } });
    if (device?.revokedAt) {
      throw new ApiError("FORBIDDEN", "This device has been signed out by an administrator. Contact support to restore it.");
    }
    if (!device) {
      const activeDevices = await tx.device.count({ where: { userId, revokedAt: null } });
      if (activeDevices >= limits.devices) {
        throw new ApiError(
          "DEVICE_LIMIT_REACHED",
          `You can use Talentra on up to ${limits.devices} devices. Remove a device from Settings → Security on another device, or ask your account admin.`,
        );
      }
      device = await tx.device.create({ data: { userId, fingerprintHash, label: deviceLabel(client.userAgent) } });
    } else {
      await tx.device.update({ where: { id: device.id }, data: { lastSeenAt: new Date() } });
    }

    // Session concurrency: evict the oldest active sessions beyond the limit.
    const active = await tx.session.findMany({
      where: { userId, revokedAt: null, expiresAt: { gt: new Date() } },
      orderBy: { lastSeenAt: "asc" },
      select: { id: true },
    });
    const excess = active.length - (limits.sessions - 1);
    if (excess > 0) {
      await tx.session.updateMany({
        where: { id: { in: active.slice(0, excess).map((s) => s.id) } },
        data: { revokedAt: new Date() },
      });
    }

    await tx.userAccount.update({
      where: { id: userId },
      data: { lastLoginAt: new Date(), failedLogins: 0, lockedUntil: null },
    });

    return tx.session.create({
      data: {
        userId,
        deviceId: device.id,
        tokenHash: sha256(token),
        ipAddress: client.ip ?? null,
        userAgent: client.userAgent?.slice(0, 500) ?? null,
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
      },
    });
  });

  return { token, deviceToken: devToken, session };
}

export async function setSessionCookies(token: string, deviceToken: string) {
  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_TTL_MS / 1000,
  });
  store.set(DEVICE_COOKIE, deviceToken, {
    httpOnly: true,
    secure: isProd,
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 365 * 2,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

/** Resolves the current session from the cookie. Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const session = await db.session.findUnique({
    where: { tokenHash: sha256(token) },
    select: {
      id: true,
      expiresAt: true,
      revokedAt: true,
      lastSeenAt: true,
      user: {
        select: {
          id: true,
          email: true,
          fullName: true,
          status: true,
          deletedAt: true,
          role: { select: { code: true } },
          candidateProfile: { select: { id: true } },
          memberships: { where: { isActive: true }, select: { organisationId: true }, take: 1, orderBy: { joinedAt: "asc" } },
        },
      },
    },
  });

  if (!session || session.revokedAt || session.expiresAt <= new Date()) return null;
  const u = session.user;
  if (u.status !== "active" || u.deletedAt) return null;

  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL_MS) {
    // Sliding expiry; best-effort, never blocks the request on failure.
    await db.session
      .update({
        where: { id: session.id },
        data: { lastSeenAt: new Date(), expiresAt: new Date(Date.now() + SESSION_TTL_MS) },
      })
      .catch(() => undefined);
  }

  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role.code as Role,
    sessionId: session.id,
    organisationId: u.memberships[0]?.organisationId ?? null,
    candidateProfileId: u.candidateProfile?.id ?? null,
  };
});

export async function requireUser() {
  const user = await getSessionUser();
  if (!user) throw unauthenticated();
  return user;
}

export async function requirePermission(permission: Permission) {
  const user = await requireUser();
  if (!hasPermission(user.role, permission)) {
    throw new ApiError("FORBIDDEN", "You do not have permission to perform this action");
  }
  return user;
}

export async function revokeSession(sessionId: string) {
  await db.session.updateMany({ where: { id: sessionId, revokedAt: null }, data: { revokedAt: new Date() } });
}
