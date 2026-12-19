import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { getLookups, publicJobsWhere } from "@/server/jobs";
import { createMasterEntry, listMasterData, updateMasterEntry } from "@/server/master-data";
import { imposeRestriction, liftRestriction, listRestrictions } from "@/server/restrictions";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

describe("reference data", () => {
  it("adds, renames and switches entries off, and pickers follow at once", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    const name = `Test skill ${Date.now()}`;
    const { id } = await createMasterEntry(admin, "skill", { name, extra: "Testing" });
    expect((await getLookups()).skills.some((s) => s.id === id)).toBe(true);
    await expectApiError(createMasterEntry(admin, "skill", { name: name.toUpperCase() }), "CONFLICT");
    await updateMasterEntry(admin, "skill", id, { name: `${name} renamed` });
    await updateMasterEntry(admin, "skill", id, { isActive: false });
    expect((await getLookups()).skills.some((s) => s.id === id)).toBe(false);
    const listed = await listMasterData(admin, "skill", name);
    expect(listed.rows[0]).toMatchObject({ name: `${name} renamed`, isActive: false, extra: "Testing" });
  });

  it("needs a state for a city and a whole-number level for a qualification", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    await expectApiError(createMasterEntry(admin, "city", { name: `Town ${Date.now()}` }), "VALIDATION_FAILED");
    const state = await db.state.findFirstOrThrow({ select: { id: true } });
    await createMasterEntry(admin, "city", { name: `Town ${Date.now()}`, stateId: state.id });
    await expectApiError(createMasterEntry(admin, "qualification", { name: `Cert ${Date.now()}`, extra: "high" }), "VALIDATION_FAILED");
  });

  it("is for administrators only", async () => {
    await expectApiError(listMasterData(await asUser("employer@demo.talentra.test"), "skill"), "FORBIDDEN");
  });
});

describe("restrictions", () => {
  async function freshEmployerOrg() {
    const role = await db.role.findUniqueOrThrow({ where: { code: "employer" } });
    const org = await db.organisation.create({ data: { type: "employer", name: `Restricted Test Co ${Date.now()}`, slug: `restricted-test-${Date.now()}`, verificationStatus: "verified" } });
    const u = await db.userAccount.create({ data: { email: uniqueEmail("rorg"), fullName: "Org Member", passwordHash: await hashPassword("Sample-Passw0rd"), roleId: role.id } });
    await db.organisationMember.create({ data: { organisationId: org.id, userId: u.id, memberRole: "employer" } });
    const job = await db.jobRequirement.create({ data: { organisationId: org.id, createdById: u.id, title: "Restriction test role", slug: `restriction-test-${Date.now()}`, description: "A sample role used by the restriction tests.", status: "published", publishedAt: new Date(), employmentTypeId: (await db.employmentType.findFirstOrThrow()).id, workTypeId: (await db.workType.findFirstOrThrow()).id } });
    return { org, member: u, job };
  }

  it("restricting an organisation hides its jobs and tells members; lifting brings them back", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    const { org, member, job } = await freshEmployerOrg();
    const visible = () => db.jobRequirement.count({ where: { AND: [{ id: job.id }, publicJobsWhere()] } });
    expect(await visible()).toBe(1);
    const r = await imposeRestriction(admin, { target: "organisation", id: org.id, reason: "Reported fake job posts" });
    expect(await visible()).toBe(0);
    expect(await db.notification.count({ where: { userId: member.id, type: "organisation.restricted" } })).toBe(1);
    await expectApiError(imposeRestriction(admin, { target: "organisation", id: org.id, reason: "Again, twice over" }), "CONFLICT");
    expect((await listRestrictions(admin, "open")).rows.some((x) => x.id === r.id)).toBe(true);
    await liftRestriction(admin, r.id, "Checked and cleared");
    expect(await visible()).toBe(1);
    await expectApiError(liftRestriction(admin, r.id, "Checked and cleared"), "INVALID_TRANSITION");
  });

  it("restricting a person suspends and signs them out; admins are protected from admins", async () => {
    const admin = await asUser("admin@demo.talentra.test");
    const { registerUser } = await import("@/server/auth-service");
    const email = uniqueEmail("rperson");
    await registerUser({ accountType: "candidate", fullName: "Restricted Person", email, password: "Correct-Horse-42", acceptTerms: true }, {});
    const target = await asUser(email);
    const r = await imposeRestriction(admin, { target: "user", id: target.id, reason: "Spam applications" });
    expect((await db.userAccount.findUniqueOrThrow({ where: { id: target.id } })).status).toBe("suspended");
    expect(await db.session.count({ where: { userId: target.id, revokedAt: null } })).toBe(0);
    await liftRestriction(admin, r.id, "Appeal accepted");
    expect((await db.userAccount.findUniqueOrThrow({ where: { id: target.id } })).status).toBe("active");
    const superAdmin = await asUser("superadmin@demo.talentra.test");
    await expectApiError(imposeRestriction(admin, { target: "user", id: superAdmin.id, reason: "Not allowed here" }), "FORBIDDEN");
    await expectApiError(imposeRestriction(await asUser("employer@demo.talentra.test"), { target: "user", id: target.id, reason: "Not allowed here" }), "FORBIDDEN");
  });
});
