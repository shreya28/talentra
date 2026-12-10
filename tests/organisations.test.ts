import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { sha256 } from "@/lib/auth/tokens";
import type { SessionUser } from "@/lib/auth/session";
import { getWorkableJobOrThrow } from "@/lib/auth/policy";
import { organisationUpdateSchema } from "@/lib/validation/organisations";
import {
  acceptInvitation,
  assignRecruiter,
  decideVerification,
  describeInvitation,
  getOrganisation,
  inviteMember,
  jobAssignments,
  listOrganisations,
  requestVerification,
  revokeInvitation,
  saveLocation,
  unassignRecruiter,
  updateMember,
  updateOrganisation,
} from "@/server/organisations";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

const PASSWORD = "Sample-Passw0rd";

/** A fresh employer organisation with one administrator, so tests never change the shared seed. */
async function freshOrganisation() {
  const role = await db.role.findUniqueOrThrow({ where: { code: "employer" } });
  const org = await db.organisation.create({ data: { type: "employer", name: "Sample Org", slug: `sample-${Date.now()}-${Math.random().toString(36).slice(2, 8)}` } });
  const owner = await db.userAccount.create({ data: { email: uniqueEmail("owner"), fullName: "Sample Owner", passwordHash: await hashPassword(PASSWORD), roleId: role.id } });
  await db.organisationMember.create({ data: { organisationId: org.id, userId: owner.id, memberRole: "account_admin" } });
  return { org, admin: await asUser(owner.email) };
}

/** Invites `memberRole` and accepts as a brand-new account; returns the member's SessionUser. */
async function addMember(admin: SessionUser, organisationId: string, memberRole: "recruiter" | "employer" | "account_admin") {
  const email = uniqueEmail(memberRole);
  const inv = await inviteMember(admin, organisationId, { email, memberRole });
  await acceptInvitation(inv.path.split("/").pop()!, { mode: "new", fullName: `Sample ${memberRole}`, password: PASSWORD, acceptTerms: true }, null, null);
  return asUser(email);
}

const tokenOf = (path: string) => path.split("/").pop()!;

async function testJob(organisationId: string, createdById: string, title: string) {
  return db.jobRequirement.create({
    data: {
      organisationId, createdById, title, slug: `test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      description: "Sample description for a test job.",
      employmentTypeId: (await db.employmentType.findFirstOrThrow()).id,
      workTypeId: (await db.workType.findFirstOrThrow()).id,
    },
  });
}

describe("organisation scope", () => {
  it("lets members view their organisation and hides colleagues' emails from non-administrators", async () => {
    const { org, admin } = await freshOrganisation();
    const manager = await addMember(admin, org.id, "employer");
    const asAdmin = await getOrganisation(admin, org.id);
    expect(asAdmin.canManage).toBe(true);
    expect(asAdmin.members.every((m) => m.user.email)).toBe(true);
    const asManager = await getOrganisation(manager, org.id);
    expect(asManager.canManage).toBe(false);
    expect(asManager.members.every((m) => m.user.email === null)).toBe(true);
    expect(asManager.invitations).toEqual([]);
  });

  it("returns 404 to outsiders and 403 to members who are not administrators", async () => {
    const { org, admin } = await freshOrganisation();
    const outsider = await asUser("employer@demo.talentra.test");
    await expectApiError(getOrganisation(outsider, org.id), "NOT_FOUND");
    await expectApiError(updateOrganisation(outsider, org.id, { name: "Taken over" }), "NOT_FOUND");
    const manager = await addMember(admin, org.id, "employer");
    await expectApiError(updateOrganisation(manager, org.id, { name: "Renamed" }), "FORBIDDEN");
    expect(await db.auditLog.count({ where: { actorId: manager.id, action: "organisation.manage_denied" } })).toBe(1);
    const platform = await asUser("admin@demo.talentra.test");
    expect((await getOrganisation(platform, org.id)).canManage).toBe(true);
  });
});

describe("profile and verification", () => {
  it("validates Indian identifiers by format", () => {
    expect(organisationUpdateSchema.safeParse({ taxIdentifier: "33AAACS1234A1Z5" }).success).toBe(true);
    expect(organisationUpdateSchema.safeParse({ taxIdentifier: "NOT-A-GSTIN" }).success).toBe(false);
    expect(organisationUpdateSchema.safeParse({ registrationNumber: "U85500TN2024PTC000001" }).success).toBe(true);
    expect(organisationUpdateSchema.safeParse({ website: "http://insecure.example" }).success).toBe(false);
    expect(organisationUpdateSchema.safeParse({ ownerId: "x" }).success).toBe(false);
  });

  it("needs legal identity before verification, is decided by a person, and re-verifies after identity changes", async () => {
    const { org, admin } = await freshOrganisation();
    await expectApiError(requestVerification(admin, org.id), "VALIDATION_FAILED");
    await updateOrganisation(admin, org.id, { legalName: "Sample Org Private Limited", taxIdentifier: "33AAACS1234A1Z5" });
    expect((await requestVerification(admin, org.id)).verificationStatus).toBe("pending");
    await expectApiError(requestVerification(admin, org.id), "INVALID_TRANSITION");
    await expectApiError(decideVerification(admin, org.id, "verified", "Self-approval"), "FORBIDDEN");

    const platform = await asUser("admin@demo.talentra.test");
    await decideVerification(platform, org.id, "verified", "GSTIN checked against the registry");
    const row = await db.organisation.findUniqueOrThrow({ where: { id: org.id } });
    expect(row.verificationStatus).toBe("verified");
    expect(row.verificationDecidedById).toBe(platform.id);
    expect(await db.notification.count({ where: { userId: admin.id, type: "organisation.verification" } })).toBe(1);

    expect((await updateOrganisation(admin, org.id, { description: "We hire engineers." })).reverify).toBe(false);
    const changed = await updateOrganisation(admin, org.id, { legalName: "Sample Org Limited" });
    expect(changed).toMatchObject({ reverify: true, verificationStatus: "pending" });
  });

  it("keeps a single headquarters", async () => {
    const { org, admin } = await freshOrganisation();
    const city = await db.city.findFirstOrThrow({ where: { isActive: true } });
    await saveLocation(admin, org.id, { label: "Head office", cityId: city.id, isHeadquarters: true });
    await saveLocation(admin, org.id, { label: "New office", cityId: city.id, isHeadquarters: true });
    const hq = await db.organisationLocation.findMany({ where: { organisationId: org.id, isHeadquarters: true } });
    expect(hq.map((l) => l.label)).toEqual(["New office"]);
  });
});

describe("invitations", () => {
  it("stores only a hash, shows the link once and creates the account with the matching role", async () => {
    const { org, admin } = await freshOrganisation();
    const email = uniqueEmail("rec");
    const inv = await inviteMember(admin, org.id, { email, memberRole: "recruiter", title: "Recruiter" });
    const token = tokenOf(inv.path);
    const stored = await db.organisationInvitation.findUniqueOrThrow({ where: { id: inv.id } });
    expect(stored.tokenHash).not.toContain(token);
    expect(JSON.stringify(await db.auditLog.findMany({ where: { entityId: inv.id } }))).not.toContain(email);

    expect(await describeInvitation(token)).toMatchObject({ state: "open", organisationName: "Sample Org", roleLabel: "Recruiter", accountExists: false });
    await acceptInvitation(token, { mode: "new", fullName: "New Recruiter", password: PASSWORD, acceptTerms: true }, null, null);
    const user = await db.userAccount.findUniqueOrThrow({ where: { email }, select: { role: { select: { code: true } }, memberships: true } });
    expect(user.role.code).toBe("recruiter");
    expect(user.memberships).toMatchObject([{ organisationId: org.id, memberRole: "recruiter", title: "Recruiter", isActive: true }]);
    expect((await describeInvitation(token)).state).toBe("accepted");
    await expectApiError(acceptInvitation(token, { mode: "new", fullName: "Again", password: PASSWORD, acceptTerms: true }, null, null), "NOT_FOUND");
  });

  it("refuses roles the organisation type cannot hold, duplicates and revoked links", async () => {
    const { org, admin } = await freshOrganisation();
    await expectApiError(inviteMember(admin, org.id, { email: uniqueEmail("x"), memberRole: "placement_officer" }), "VALIDATION_FAILED");
    const email = uniqueEmail("dup");
    const inv = await inviteMember(admin, org.id, { email, memberRole: "employer" });
    await expectApiError(inviteMember(admin, org.id, { email: email.toUpperCase(), memberRole: "employer" }), "CONFLICT");
    await revokeInvitation(admin, org.id, inv.id);
    expect((await describeInvitation(tokenOf(inv.path))).state).toBe("revoked");
    await expectApiError(acceptInvitation(tokenOf(inv.path), { mode: "new", fullName: "Late", password: PASSWORD, acceptTerms: true }, null, null), "NOT_FOUND");
    expect((await describeInvitation("not-a-real-token")).state).toBe("invalid");
  });

  it("joins an existing account only for the invited email, the matching role and no other organisation", async () => {
    const { org, admin } = await freshOrganisation();
    const candidate = await asUser("candidate@demo.talentra.test");
    const forCandidate = await inviteMember(admin, org.id, { email: candidate.email, memberRole: "recruiter" });
    expect((await describeInvitation(tokenOf(forCandidate.path))).accountExists).toBe(true);
    await expectApiError(acceptInvitation(tokenOf(forCandidate.path), { mode: "existing" }, candidate, null), "CONFLICT");
    const someoneElse = await asUser("recruiter@demo.talentra.test");
    await expectApiError(acceptInvitation(tokenOf(forCandidate.path), { mode: "existing" }, someoneElse, null), "FORBIDDEN");

    const busy = await inviteMember(admin, org.id, { email: someoneElse.email, memberRole: "recruiter" });
    await expectApiError(acceptInvitation(tokenOf(busy.path), { mode: "existing" }, someoneElse, null), "CONFLICT"); // already in another organisation
    await expectApiError(acceptInvitation(tokenOf(busy.path), { mode: "new", fullName: "Copy", password: PASSWORD, acceptTerms: true }, null, null), "CONFLICT");
  });
});

describe("members", () => {
  it("keeps at least one administrator and never lets administrators remove themselves", async () => {
    const { org, admin } = await freshOrganisation();
    const self = await db.organisationMember.findFirstOrThrow({ where: { organisationId: org.id, userId: admin.id } });
    await expectApiError(updateMember(admin, org.id, self.id, { isActive: false }), "BAD_REQUEST");
    const second = await addMember(admin, org.id, "account_admin");
    const secondRow = await db.organisationMember.findFirstOrThrow({ where: { organisationId: org.id, userId: second.id } });
    await updateMember(second, org.id, self.id, { memberRole: "employer" });
    await expectApiError(updateMember(admin, org.id, secondRow.id, { isActive: false }), "FORBIDDEN"); // no longer an administrator
  });

  it("removing a member ends their sessions, seats and assignments, and their access to the jobs", async () => {
    const { org, admin } = await freshOrganisation();
    const recruiter = await addMember(admin, org.id, "recruiter");
    const job = await testJob(org.id, admin.id, "Sample role");
    await assignRecruiter(admin, job.id, recruiter.id);
    expect((await getWorkableJobOrThrow(recruiter, job.id)).id).toBe(job.id);
    await db.session.create({ data: { userId: recruiter.id, tokenHash: sha256(`${Date.now()}${Math.random()}`), expiresAt: new Date(Date.now() + 3600_000) } });

    const row = await db.organisationMember.findFirstOrThrow({ where: { organisationId: org.id, userId: recruiter.id } });
    expect((await updateMember(admin, org.id, row.id, { isActive: false })).removedAssignments).toBe(1);
    expect(await db.session.count({ where: { userId: recruiter.id, revokedAt: null } })).toBe(0);
    await expectApiError(getWorkableJobOrThrow(await asUser(recruiter.email), job.id), "NOT_FOUND");
  });
});

describe("recruiter assignment", () => {
  it("assigns only active recruiters of the job's organisation, notifies them and audits", async () => {
    const { org, admin } = await freshOrganisation();
    const recruiter = await addMember(admin, org.id, "recruiter");
    const manager = await addMember(admin, org.id, "employer");
    const job = await testJob(org.id, admin.id, "Assigned role");
    const foreignRecruiter = await asUser("recruiter@demo.talentra.test");
    await expectApiError(assignRecruiter(admin, job.id, foreignRecruiter.id), "NOT_FOUND");
    await expectApiError(assignRecruiter(admin, job.id, manager.id), "NOT_FOUND"); // not a recruiter
    await expectApiError(assignRecruiter(foreignRecruiter, job.id, recruiter.id), "FORBIDDEN"); // recruiters cannot assign

    await assignRecruiter(manager, job.id, recruiter.id); // hiring managers may assign
    await expectApiError(assignRecruiter(admin, job.id, recruiter.id), "CONFLICT");
    const view = await jobAssignments(admin, job.id);
    expect(view.assigned.map((a) => a.recruiterId)).toEqual([recruiter.id]);
    expect(view.recruiters.map((r) => r.id)).toEqual([recruiter.id]);
    expect(await db.notification.count({ where: { userId: recruiter.id, type: "job.assigned" } })).toBe(1);

    const outsider = await asUser("employer@demo.talentra.test");
    await expectApiError(jobAssignments(outsider, job.id), "NOT_FOUND");
    await unassignRecruiter(admin, job.id, recruiter.id);
    await expectApiError(getWorkableJobOrThrow(recruiter, job.id), "NOT_FOUND");
    expect(await db.auditLog.count({ where: { entityId: job.id, action: { in: ["job.recruiter_assigned", "job.recruiter_unassigned"] } } })).toBe(2);
  });
});

describe("platform list", () => {
  it("is for platform administrators only and filters by verification state", async () => {
    const platform = await asUser("superadmin@demo.talentra.test");
    const pending = await listOrganisations(platform, { verification: "pending", page: 1 });
    expect(pending.rows.every((r) => r.verificationStatus === "pending")).toBe(true);
    await expectApiError(listOrganisations(await asUser("employer@demo.talentra.test"), { page: 1 }), "FORBIDDEN");
  });
});
