import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError } from "@/lib/api/errors";
import { getDummyHash, hashPassword, verifyPassword } from "@/lib/auth/password";
import { createSession } from "@/lib/auth/session";
import { sha256 } from "@/lib/auth/tokens";
import type { Role } from "@/lib/auth/permissions";
import type { RegisterInput, SignInInput } from "@/lib/validation/auth";
import { uniqueSlug } from "@/lib/slug";

const MAX_FAILED = 5;
const LOCK_MS = 15 * 60 * 1000;
const TERMS_VERSION = "2026-12";

type Client = { ip?: string | null; userAgent?: string | null };

export async function registerUser(input: RegisterInput, client: Client) {
  const existing = await db.userAccount.findUnique({ where: { email: input.email }, select: { id: true } });
  if (existing) throw new ApiError("CONFLICT", "An account with this email already exists. Try signing in.");

  const passwordHash = await hashPassword(input.password);
  const roleCode: Role = input.accountType === "candidate" ? "candidate" : "employer";

  const user = await db.$transaction(async (tx) => {
    const role = await tx.role.findUniqueOrThrow({ where: { code: roleCode } });
    const created = await tx.userAccount.create({
      data: { email: input.email, passwordHash, fullName: input.fullName, roleId: role.id },
    });

    if (roleCode === "candidate") {
      await tx.candidateProfile.create({ data: { userId: created.id, completionScore: 0 } }); // empty profile scores 0 (see lib/profile-score)
    } else {
      const org = await tx.organisation.create({
        data: { type: "employer", name: input.organisationName!, slug: uniqueSlug(input.organisationName!) },
      });
      await tx.organisationMember.create({
        data: { organisationId: org.id, userId: created.id, memberRole: "account_admin" },
      });
    }

    await tx.consentRecord.create({
      data: { userId: created.id, purpose: "terms_of_service", policyVersion: TERMS_VERSION, granted: true, ipAddress: client.ip ?? null },
    });
    await tx.notificationPreference.create({ data: { userId: created.id } });
    await audit({ actor: { id: created.id, role: roleCode }, action: "user.registered", entityType: "user_account", entityId: created.id, ip: client.ip }, tx);
    return { ...created, role: roleCode };
  });

  return user;
}

export async function signIn(input: SignInInput, deviceToken: string | undefined, client: Client) {
  const emailHash = sha256(input.email);
  const user = await db.userAccount.findUnique({
    where: { email: input.email },
    select: { id: true, passwordHash: true, status: true, deletedAt: true, lockedUntil: true, failedLogins: true, role: { select: { code: true } } },
  });

  const fail = async (reason: string, userId: string | null) => {
    await db.loginEvent.create({
      data: { userId, emailHash, succeeded: false, reason, ipAddress: client.ip ?? null, userAgent: client.userAgent?.slice(0, 500) ?? null },
    });
  };
  const generic = new ApiError("UNAUTHENTICATED", "Email or password is incorrect");

  if (!user || user.deletedAt) {
    await verifyPassword(await getDummyHash(), input.password); // keep timing uniform
    await fail("unknown_account", null);
    throw generic;
  }

  if (user.lockedUntil && user.lockedUntil > new Date()) {
    await fail("locked", user.id);
    throw new ApiError("RATE_LIMITED", "Too many failed attempts. Try again in 15 minutes or reset your password.");
  }

  const valid = await verifyPassword(user.passwordHash, input.password);
  if (!valid) {
    const failed = user.failedLogins + 1;
    await db.userAccount.update({
      where: { id: user.id },
      data: { failedLogins: failed, lockedUntil: failed >= MAX_FAILED ? new Date(Date.now() + LOCK_MS) : null },
    });
    await fail("bad_password", user.id);
    throw generic;
  }

  if (user.status !== "active") {
    await fail(`status_${user.status}`, user.id);
    throw new ApiError("FORBIDDEN", user.status === "suspended" ? "This account is suspended. Contact support." : "This account is not active.");
  }

  const result = await createSession(user.id, deviceToken, client);
  await db.loginEvent.create({
    data: { userId: user.id, emailHash, succeeded: true, ipAddress: client.ip ?? null, userAgent: client.userAgent?.slice(0, 500) ?? null },
  });
  await audit({ actor: { id: user.id, role: user.role.code as Role }, action: "session.created", entityType: "session", entityId: result.session.id, ip: client.ip });
  return result;
}
