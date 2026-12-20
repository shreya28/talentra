import { afterEach, describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { env } from "@/lib/env";
import { DEMO_ACCOUNTS, type DemoAccount } from "@/lib/auth/demo";
import { signInDemo } from "@/server/auth-service";
import { expectApiError } from "./helpers";

const client = { ip: "127.0.0.1", userAgent: "vitest" };
const original = env.DEMO_SIGN_IN;
afterEach(() => {
  env.DEMO_SIGN_IN = original;
});

describe("one-click demo sign-in", () => {
  it("is off unless switched on (tests run outside development)", async () => {
    env.DEMO_SIGN_IN = undefined;
    await expectApiError(signInDemo("candidate", undefined, client), "NOT_FOUND");
    env.DEMO_SIGN_IN = "off";
    await expectApiError(signInDemo("candidate", undefined, client), "NOT_FOUND");
  });

  it("signs in to the demo candidate without a password and records it as a demo", async () => {
    env.DEMO_SIGN_IN = "on";
    const { session } = await signInDemo("candidate", undefined, client);
    const user = await db.userAccount.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS.candidate.email }, select: { id: true } });
    expect(session.userId).toBe(user.id);
    const event = await db.loginEvent.findFirstOrThrow({ where: { userId: user.id, reason: "demo" }, orderBy: { createdAt: "desc" } });
    expect(event.succeeded).toBe(true);
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "session.created", entityId: session.id } });
    expect(log.metadata).toMatchObject({ method: "demo" });
  });

  it("only offers fictional, non-administrator accounts", () => {
    for (const demo of Object.values(DEMO_ACCOUNTS)) {
      expect(demo.email).toMatch(/@demo\.talentra\.test$/);
      expect(["admin", "super_admin"]).not.toContain(demo.role);
    }
  });

  it("rejects an unknown account", async () => {
    env.DEMO_SIGN_IN = "on";
    await expectApiError(signInDemo("admin" as DemoAccount, undefined, client), "NOT_FOUND");
  });

  it("refuses if a demo account's role was changed, so it can never open an administrator", async () => {
    env.DEMO_SIGN_IN = "on";
    const user = await db.userAccount.findUniqueOrThrow({ where: { email: DEMO_ACCOUNTS.recruiter.email }, select: { id: true, roleId: true } });
    const admin = await db.role.findUniqueOrThrow({ where: { code: "admin" } });
    await db.userAccount.update({ where: { id: user.id }, data: { roleId: admin.id } });
    try {
      await expectApiError(signInDemo("recruiter", undefined, client), "NOT_FOUND");
    } finally {
      await db.userAccount.update({ where: { id: user.id }, data: { roleId: user.roleId } });
    }
  });
});
