import { db } from "@/lib/db";
import type { Role } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { ApiError, type ErrorCode } from "@/lib/api/errors";

/** Builds the same SessionUser shape the app derives from a session cookie. */
export async function asUser(email: string): Promise<SessionUser> {
  const u = await db.userAccount.findUniqueOrThrow({
    where: { email },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: { select: { code: true } },
      candidateProfile: { select: { id: true } },
      memberships: { where: { isActive: true }, select: { organisationId: true }, take: 1, orderBy: { joinedAt: "asc" } },
    },
  });
  return {
    id: u.id,
    email: u.email,
    fullName: u.fullName,
    role: u.role.code as Role,
    sessionId: "test",
    organisationId: u.memberships[0]?.organisationId ?? null,
    candidateProfileId: u.candidateProfile?.id ?? null,
  };
}

export async function expectApiError(p: Promise<unknown>, code: ErrorCode): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    if (e instanceof ApiError && e.code === code) return e;
    throw new Error(`Expected ApiError ${code}, got ${e instanceof ApiError ? `${e.code}: ${e.message}` : String(e)}`);
  }
  throw new Error(`Expected ApiError ${code}, but the call succeeded`);
}

export const uniqueEmail = (tag: string) => `${tag}.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
