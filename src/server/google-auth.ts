import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError } from "@/lib/api/errors";
import { createSession } from "@/lib/auth/session";
import { sha256 } from "@/lib/auth/tokens";
import type { Role } from "@/lib/auth/permissions";
import type { GoogleClaims, PendingGoogle } from "@/lib/auth/google";
import { createAccount } from "./auth-service";

/**
 * What happens when someone comes back from Google.
 *
 * Linking rule: a Google account is attached to a Talentra account only (a) when the account is
 * created with Google, or (b) by its signed-in owner from Settings. It is never attached because
 * the emails match: Talentra does not verify emails, so someone could register a victim's email
 * with their own password first, and automatic linking would then hand them the victim's sign-ins.
 */

export type GoogleErrorCode =
  | "cancelled" | "failed" | "expired" | "unverified" | "not_configured"
  | "no_account" | "email_in_use" | "inactive" | "device_limit" | "device_revoked"
  | "signed_out" | "linked_elsewhere" | "already_linked";

export type GoogleOutcome =
  | { kind: "session"; token: string; deviceToken: string; redirect: string }
  | { kind: "linked" }
  | { kind: "error"; code: GoogleErrorCode };

type Client = { ip?: string | null; userAgent?: string | null };
type CurrentUser = { id: string; role: Role } | null;

const PROVIDER = "google";
const fail = (code: GoogleErrorCode): GoogleOutcome => ({ kind: "error", code });

function fallbackName(email: string) {
  const local = email.split("@")[0]?.replace(/[._-]+/g, " ").trim() ?? "";
  return local.length >= 2 ? local.slice(0, 150) : "Talentra member";
}

async function loginEvent(userId: string | null, email: string, succeeded: boolean, reason: string, client: Client) {
  await db.loginEvent.create({
    data: { userId, emailHash: sha256(email), succeeded, reason, ipAddress: client.ip ?? null, userAgent: client.userAgent?.slice(0, 500) ?? null },
  });
}

async function openSession(userId: string, role: Role, email: string, deviceToken: string | undefined, client: Client, redirect: string): Promise<GoogleOutcome> {
  let result;
  try {
    result = await createSession(userId, deviceToken, client);
  } catch (e) {
    if (e instanceof ApiError) {
      await loginEvent(userId, email, false, e.code === "DEVICE_LIMIT_REACHED" ? "google_device_limit" : "google_device_revoked", client);
      return fail(e.code === "DEVICE_LIMIT_REACHED" ? "device_limit" : "device_revoked");
    }
    throw e;
  }
  await db.userIdentity.updateMany({ where: { userId, provider: PROVIDER }, data: { lastUsedAt: new Date() } });
  await loginEvent(userId, email, true, "google", client);
  await audit({ actor: { id: userId, role }, action: "session.created", entityType: "session", entityId: result.session.id, ip: client.ip, metadata: { method: "google" } });
  return { kind: "session", token: result.token, deviceToken: result.deviceToken, redirect };
}

async function link(claims: GoogleClaims, current: CurrentUser, client: Client): Promise<GoogleOutcome> {
  if (!current) return fail("signed_out");
  const existing = await db.userIdentity.findUnique({ where: { provider_subject: { provider: PROVIDER, subject: claims.sub } }, select: { userId: true } });
  if (existing) return existing.userId === current.id ? { kind: "linked" } : fail("linked_elsewhere");
  const own = await db.userIdentity.findUnique({ where: { userId_provider: { userId: current.id, provider: PROVIDER } }, select: { id: true } });
  if (own) return fail("already_linked");
  try {
    const row = await db.userIdentity.create({ data: { userId: current.id, provider: PROVIDER, subject: claims.sub, email: claims.email } });
    await audit({ actor: current, action: "identity.linked", entityType: "user_identity", entityId: row.id, ip: client.ip, metadata: { provider: PROVIDER } });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail("linked_elsewhere");
    throw e;
  }
  return { kind: "linked" };
}

export async function completeGoogle(
  claims: GoogleClaims,
  pending: PendingGoogle,
  current: CurrentUser,
  deviceToken: string | undefined,
  client: Client,
): Promise<GoogleOutcome> {
  if (pending.intent === "link") return link(claims, current, client);

  // 1. A Google account already linked: sign in to its Talentra account.
  const identity = await db.userIdentity.findUnique({
    where: { provider_subject: { provider: PROVIDER, subject: claims.sub } },
    select: { user: { select: { id: true, email: true, status: true, deletedAt: true, role: { select: { code: true } } } } },
  });
  if (identity) {
    const u = identity.user;
    if (u.deletedAt || u.status !== "active") {
      await loginEvent(u.id, u.email, false, `google_status_${u.deletedAt ? "deleted" : u.status}`, client);
      return fail("inactive");
    }
    const redirect = pending.intent === "signin" ? pending.next : "/app";
    return openSession(u.id, u.role.code as Role, u.email, deviceToken, client, redirect);
  }

  // 2. Not linked, but the email belongs to an account: the owner must sign in and link it.
  const byEmail = await db.userAccount.findUnique({ where: { email: claims.email }, select: { id: true } });
  if (byEmail) {
    await loginEvent(byEmail.id, claims.email, false, "google_not_linked", client);
    return fail("email_in_use");
  }

  // 3. No account at all.
  if (pending.intent === "signin") return fail("no_account");

  let user;
  try {
    user = await createAccount(
      {
        email: claims.email,
        fullName: claims.name ?? fallbackName(claims.email),
        passwordHash: null,
        accountType: pending.accountType,
        organisationName: pending.organisationName,
        emailVerifiedAt: new Date(), // Google confirmed it (email_verified)
      },
      client,
      async (tx, userId) => {
        await tx.userIdentity.create({ data: { userId, provider: PROVIDER, subject: claims.sub, email: claims.email } });
      },
    );
  } catch (e) {
    // Lost a race with another sign-up for the same email or Google account.
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail("email_in_use");
    throw e;
  }
  return openSession(user.id, user.role, user.email, deviceToken, client, "/app?welcome=1");
}

/** Removes the linked Google account. Refused when it is the only way to sign in. */
export async function unlinkGoogle(actor: { id: string; role: Role }, client: Client) {
  const user = await db.userAccount.findUniqueOrThrow({ where: { id: actor.id }, select: { passwordHash: true, identities: { where: { provider: PROVIDER }, select: { id: true } } } });
  const identity = user.identities[0];
  if (!identity) throw new ApiError("NOT_FOUND", "No Google account is linked");
  if (!user.passwordHash) {
    throw new ApiError("CONFLICT", "Your account was created with Google and has no password, so Google is how you sign in. It can't be unlinked.");
  }
  await db.userIdentity.delete({ where: { id: identity.id } });
  await audit({ actor, action: "identity.unlinked", entityType: "user_identity", entityId: identity.id, ip: client.ip, metadata: { provider: PROVIDER } });
}

/** For Settings: which sign-in methods the account has. */
export async function signInMethods(userId: string) {
  const u = await db.userAccount.findUniqueOrThrow({
    where: { id: userId },
    select: { passwordHash: true, identities: { where: { provider: PROVIDER }, select: { email: true, createdAt: true, lastUsedAt: true } } },
  });
  return { hasPassword: !!u.passwordHash, google: u.identities[0] ?? null };
}
