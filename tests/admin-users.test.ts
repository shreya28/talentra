import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { setUserStatus } from "@/server/users";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

async function freshCandidate() {
  const role = await db.role.findUniqueOrThrow({ where: { code: "candidate" }, select: { id: true } });
  const user = await db.userAccount.create({
    data: { email: uniqueEmail("suspend"), fullName: "Test Candidate", passwordHash: await hashPassword("not-a-real-password-1"), roleId: role.id },
    select: { id: true },
  });
  await db.session.create({ data: { userId: user.id, tokenHash: randomBytes(32).toString("hex"), expiresAt: new Date(Date.now() + 86400_000) } });
  return user;
}

describe("suspending and reactivating accounts", () => {
  it("suspension revokes sessions, records a restriction and is audited; reactivation lifts it", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    const target = await freshCandidate();

    await setUserStatus(admin, target.id, "suspended", "Test suspension reason");
    expect((await db.userAccount.findUniqueOrThrow({ where: { id: target.id } })).status).toBe("suspended");
    expect(await db.session.count({ where: { userId: target.id, revokedAt: null } })).toBe(0);
    expect(await db.accountRestriction.count({ where: { targetUserId: target.id, liftedAt: null } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: target.id, action: "user.suspended", actorId: admin.id } })).toBe(1);

    await setUserStatus(admin, target.id, "active", "Test reactivation reason");
    expect((await db.userAccount.findUniqueOrThrow({ where: { id: target.id } })).status).toBe("active");
    expect(await db.accountRestriction.count({ where: { targetUserId: target.id, liftedAt: null } })).toBe(0);
    expect(await db.auditLog.count({ where: { entityId: target.id, action: "user.reactivated" } })).toBe(1);
  });

  it("an admin cannot change a super admin, and the refusal is audited", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    const superAdmin = await asUser("superadmin@demo.talentra.test");
    const before = await db.auditLog.count({ where: { actorId: admin.id, entityId: superAdmin.id, outcome: "denied" } });
    await expectApiError(setUserStatus(admin, superAdmin.id, "suspended", "Should be refused"), "FORBIDDEN");
    expect((await db.userAccount.findUniqueOrThrow({ where: { id: superAdmin.id } })).status).toBe("active");
    expect(await db.auditLog.count({ where: { actorId: admin.id, entityId: superAdmin.id, outcome: "denied" } })).toBe(before + 1);
  });

  it("nobody can change their own status", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    await expectApiError(setUserStatus(admin, admin.id, "suspended", "Should be refused"), "BAD_REQUEST");
  });

  it("roles without user management are refused", async () => {
    const employer = await asUser("employer@demo.talentra.test");
    const target = await freshCandidate();
    await expectApiError(setUserStatus(employer, target.id, "suspended", "Should be refused"), "FORBIDDEN");
  });
});
