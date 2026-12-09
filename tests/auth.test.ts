import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { createSession } from "@/lib/auth/session";
import { hasPermission } from "@/lib/auth/permissions";
import { registerSchema, passwordSchema } from "@/lib/validation/auth";
import { registerUser, signIn } from "@/server/auth-service";
import { expectApiError, uniqueEmail } from "./helpers";

const PASSWORD = "Correct-Horse-42";
const client = { ip: "127.0.0.1", userAgent: "vitest" };

const candidate = (email: string, fullName = "Test Candidate") =>
  registerUser({ accountType: "candidate", fullName, email, password: PASSWORD, acceptTerms: true }, client);

describe("registration", () => {
  it("creates a candidate with a profile, consent record and audit entry", async () => {
    const user = await candidate(uniqueEmail("cand"));
    const full = await db.userAccount.findUniqueOrThrow({ where: { id: user.id }, include: { candidateProfile: true, consents: true } });
    expect(full.candidateProfile).not.toBeNull();
    expect(full.consents).toHaveLength(1);
    expect(full.passwordHash).not.toContain(PASSWORD);
    expect(await db.auditLog.count({ where: { action: "user.registered", entityId: user.id } })).toBe(1);
  });

  it("creates an employer with an organisation they administer", async () => {
    const user = await registerUser(
      { accountType: "employer", fullName: "Test Employer", email: uniqueEmail("emp"), password: PASSWORD, organisationName: "Test Org Pvt Ltd", acceptTerms: true },
      client,
    );
    const member = await db.organisationMember.findFirstOrThrow({ where: { userId: user.id } });
    expect(member.memberRole).toBe("account_admin");
  });

  it("rejects a duplicate email", async () => {
    const email = uniqueEmail("dup");
    await candidate(email);
    await expectApiError(candidate(email, "Someone Else"), "CONFLICT");
  });

  it("validates input: weak passwords, missing organisation, unaccepted terms", () => {
    expect(passwordSchema.safeParse("short").success).toBe(false);
    expect(passwordSchema.safeParse("alllowercase123").success).toBe(false);
    expect(registerSchema.safeParse({ accountType: "employer", fullName: "X Y", email: "x@example.test", password: PASSWORD, acceptTerms: true }).success).toBe(false);
    expect(registerSchema.safeParse({ accountType: "candidate", fullName: "X Y", email: "x@example.test", password: PASSWORD, acceptTerms: false }).success).toBe(false);
  });

  it("gives recruiters no permission to create or manage accounts", () => {
    expect(hasPermission("recruiter", "candidate:own_profile")).toBe(false);
    expect(hasPermission("recruiter", "user:manage")).toBe(false);
  });
});

describe("sign-in", () => {
  it("signs in, records a login event without the raw email, and audits the session", async () => {
    const email = uniqueEmail("login");
    await candidate(email);
    const { session } = await signIn({ email, password: PASSWORD }, undefined, client);
    expect(session.id).toBeTruthy();
    const events = await db.loginEvent.findMany({ where: { user: { email } } });
    expect(events.some((e) => e.succeeded)).toBe(true);
    expect(JSON.stringify(events)).not.toContain(email);
    expect(await db.auditLog.count({ where: { action: "session.created", entityId: session.id } })).toBe(1);
  });

  it("uses one generic message for unknown accounts and wrong passwords", async () => {
    const email = uniqueEmail("generic");
    await candidate(email);
    const a = await expectApiError(signIn({ email: uniqueEmail("nobody"), password: PASSWORD }, undefined, client), "UNAUTHENTICATED");
    const b = await expectApiError(signIn({ email, password: "Wrong-Password-1" }, undefined, client), "UNAUTHENTICATED");
    expect(a.message).toBe(b.message);
  });

  it("locks the account after five failed attempts, even for the right password", async () => {
    const email = uniqueEmail("lock");
    await candidate(email);
    for (let i = 0; i < 5; i++) await expectApiError(signIn({ email, password: "Wrong-Password-1" }, undefined, client), "UNAUTHENTICATED");
    await expectApiError(signIn({ email, password: PASSWORD }, undefined, client), "RATE_LIMITED");
  });

  it("blocks suspended accounts", async () => {
    const email = uniqueEmail("susp");
    const u = await candidate(email);
    await db.userAccount.update({ where: { id: u.id }, data: { status: "suspended" } });
    await expectApiError(signIn({ email, password: PASSWORD }, undefined, client), "FORBIDDEN");
  });

  it("enforces the per-user device limit", async () => {
    const u = await candidate(uniqueEmail("dev"));
    for (let i = 0; i < 5; i++) await createSession(u.id, undefined, client); // each call is a new device
    await expectApiError(createSession(u.id, undefined, client), "DEVICE_LIMIT_REACHED");
  });

  it("lets only one of two concurrent logins take the last device slot", async () => {
    const u = await candidate(uniqueEmail("race"));
    for (let i = 0; i < 4; i++) await createSession(u.id, undefined, client);
    const results = await Promise.allSettled([createSession(u.id, undefined, client), createSession(u.id, undefined, client)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.device.count({ where: { userId: u.id, revokedAt: null } })).toBe(5);
  });
});
