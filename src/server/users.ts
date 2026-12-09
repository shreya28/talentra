import "server-only";
import { db } from "@/lib/db";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { audit } from "@/lib/audit";
import { hasPermission } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";

const ADMIN_ROLES = ["admin", "super_admin"];

/** Whether `actor` may suspend or reactivate an account with role `targetRole`. Shared by the API and the UI. */
export function canChangeUserStatus(actor: Pick<SessionUser, "id" | "role">, target: { id: string; role: string }) {
  if (!hasPermission(actor.role, "user:manage") || target.id === actor.id) return false;
  return !ADMIN_ROLES.includes(target.role) || actor.role === "super_admin";
}

/**
 * Suspends or reactivates an account. Suspension revokes every session at once and records a
 * restriction; reactivation lifts open restrictions. Refusals on administrator accounts are audited.
 */
export async function setUserStatus(actor: SessionUser, id: string, status: "active" | "suspended", reason: string) {
  if (!hasPermission(actor.role, "user:manage")) throw forbidden();
  if (id === actor.id) throw new ApiError("BAD_REQUEST", "You can't change your own account status.");

  const target = await db.userAccount.findFirst({ where: { id, deletedAt: null }, select: { id: true, role: { select: { code: true } } } });
  if (!target) throw notFound("User");
  if (!canChangeUserStatus(actor, { id: target.id, role: target.role.code })) {
    // Written outside any transaction so the refusal itself is kept.
    await audit({ actor, action: "user.status_change_denied", entityType: "user_account", entityId: id, outcome: "denied", metadata: { to: status } });
    throw forbidden("Only a super admin can change an administrator's status.");
  }

  await db.$transaction(async (tx) => {
    const current = await tx.userAccount.findUniqueOrThrow({ where: { id }, select: { status: true } });
    await tx.userAccount.update({ where: { id }, data: { status } });
    if (status === "suspended") {
      await tx.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.accountRestriction.create({ data: { targetUserId: id, reason, imposedById: actor.id } });
    } else {
      await tx.accountRestriction.updateMany({ where: { targetUserId: id, liftedAt: null }, data: { liftedAt: new Date() } });
    }
    await audit({ actor, action: status === "suspended" ? "user.suspended" : "user.reactivated", entityType: "user_account", entityId: id, metadata: { from: current.status, to: status, reason } }, tx);
  });
  return { id, status };
}
