import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { recomputeCompletion } from "@/server/profile";
import { hashPassword } from "@/lib/auth/password";
import { workableApplicationsWhere } from "@/lib/auth/policy";
import { createSourcingRequest, reachableCandidates, respondToSourcingRequest, sendOutreach, sendQueuedBatch, submitCandidate } from "@/server/sourcing";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

/** A fresh consultant in the demo consultancy, so the one-request-per-job rule never trips across runs. */
async function freshConsultant() {
  const role = await db.role.findUniqueOrThrow({ where: { code: "consultant" } });
  const consultancy = await db.organisationMember.findFirstOrThrow({ where: { user: { email: "consultant@demo.talentra.test" } }, select: { organisationId: true } });
  const u = await db.userAccount.create({ data: { email: uniqueEmail("cons"), fullName: "Fresh Consultant", passwordHash: await hashPassword("Sample-Passw0rd"), roleId: role.id } });
  await db.organisationMember.create({ data: { organisationId: consultancy.organisationId, userId: u.id, memberRole: "consultant" } });
  return asUser(u.email);
}

async function consultantOpenJob() {
  const employer = await asUser("employer@demo.talentra.test");
  const job = await db.jobRequirement.findFirstOrThrow({ where: { organisationId: employer.organisationId!, status: "published" }, orderBy: { publishedAt: "desc" }, select: { id: true } });
  await db.jobRequirement.update({ where: { id: job.id }, data: { isOpenToConsultants: true } });
  return { employer, jobId: job.id };
}

async function candidate(settings: { visibility?: "public" | "employers_only"; showContactToRecruiters?: boolean } = {}) {
  const { registerUser } = await import("@/server/auth-service");
  const email = uniqueEmail("src");
  await registerUser({ accountType: "candidate", fullName: "Sourced Tester", email, password: "Correct-Horse-42", acceptTerms: true }, {});
  const user = await asUser(email);
  await db.candidateProfile.update({ where: { id: user.candidateProfileId! }, data: { visibility: settings.visibility ?? "public", showContactToRecruiters: settings.showContactToRecruiters ?? true, headline: "Sourcing sample" } });
  await recomputeCompletion(db, user.candidateProfileId!);
  return { user, id: user.candidateProfileId! };
}

describe("sourcing requests", () => {
  it("runs from request to accepted to submitted, and the employer sees the submission", async () => {
    const { employer, jobId } = await consultantOpenJob();
    const consultant = await freshConsultant();
    const req = await createSourcingRequest(employer, { jobId, consultantId: consultant.id, targetCount: 3 });
    await expectApiError(createSourcingRequest(employer, { jobId, consultantId: consultant.id, targetCount: 3 }), "CONFLICT");
    const c = await candidate();
    await expectApiError(submitCandidate(consultant, req.id, c.id), "INVALID_TRANSITION");
    await expectApiError(respondToSourcingRequest(employer, req.id, { action: "accept" }), "FORBIDDEN");
    await respondToSourcingRequest(consultant, req.id, { action: "accept" });
    const app = await submitCandidate(consultant, req.id, c.id, "Strong fit");
    const row = await db.application.findUniqueOrThrow({ where: { id: app.id } });
    expect(row.source).toBe("consultant");
    expect(row.sourcedById).toBe(consultant.id);
    expect((await db.sourcingRequest.findUniqueOrThrow({ where: { id: req.id } })).status).toBe("in_progress");
    expect(await db.notification.count({ where: { userId: c.user.id, type: "application.submitted_by_consultant" } })).toBe(1);
    expect(await db.application.count({ where: { AND: [{ id: app.id }, workableApplicationsWhere(employer)] } })).toBe(1);
    await expectApiError(submitCandidate(consultant, req.id, c.id), "CONFLICT");
    await respondToSourcingRequest(consultant, req.id, { action: "complete" });
  });

  it("submits only candidates who consent to contact, are open to consultants and have not blocked the company", async () => {
    const { employer, jobId } = await consultantOpenJob();
    const consultant = await freshConsultant();
    const req = await createSourcingRequest(employer, { jobId, consultantId: consultant.id, targetCount: 3 });
    await respondToSourcingRequest(consultant, req.id, { action: "accept" });
    const noContact = await candidate({ showContactToRecruiters: false });
    const employersOnly = await candidate({ visibility: "employers_only" });
    const blocker = await candidate();
    await db.candidateBlock.create({ data: { candidateProfileId: blocker.id, blockedOrgId: employer.organisationId! } });
    for (const c of [noContact, employersOnly, blocker]) await expectApiError(submitCandidate(consultant, req.id, c.id), "VALIDATION_FAILED");
  });

  it("refuses jobs not open to consultants and lets only the right side answer or cancel", async () => {
    const { employer, jobId } = await consultantOpenJob();
    const consultant = await freshConsultant();
    await expectApiError(createSourcingRequest(employer, { jobId, consultantId: employer.id, targetCount: 2 }), "VALIDATION_FAILED");
    const closed = await db.jobRequirement.findFirstOrThrow({ where: { organisationId: employer.organisationId!, status: { not: "published" } }, select: { id: true } });
    await expectApiError(createSourcingRequest(employer, { jobId: closed.id, consultantId: consultant.id, targetCount: 2 }), "INVALID_TRANSITION");
    const req = await createSourcingRequest(employer, { jobId, consultantId: consultant.id, targetCount: 2 });
    await expectApiError(respondToSourcingRequest(consultant, req.id, { action: "cancel" }), "FORBIDDEN");
    await respondToSourcingRequest(consultant, req.id, { action: "decline", reason: "No capacity this month" });
    expect((await db.sourcingRequest.findUniqueOrThrow({ where: { id: req.id } })).declineReason).toBe("No capacity this month");
    // Another consultant cannot see the request at all.
    await expectApiError(respondToSourcingRequest(await freshConsultant(), req.id, { action: "accept" }), "NOT_FOUND");
    // A declined request may be sent again.
    await createSourcingRequest(employer, { jobId, consultantId: consultant.id, targetCount: 2 });
  });
});

describe("outreach", () => {
  it("reaches only candidates who accept contact, in the app, and counts the rest as skipped", async () => {
    const employer = await asUser("employer@demo.talentra.test");
    const yes = await candidate({ showContactToRecruiters: true });
    const no = await candidate({ showContactToRecruiters: false });
    const r = await sendOutreach(employer, { subject: "A role for you", body: "We would like to talk about a role.", candidateProfileIds: [yes.id, no.id] });
    expect(r).toMatchObject({ sent: 1, skipped: 1 });
    expect(await db.notification.count({ where: { userId: yes.user.id, type: "outreach.message" } })).toBe(1);
    expect(await db.notification.count({ where: { userId: no.user.id, type: "outreach.message" } })).toBe(0);
    await expectApiError(sendOutreach(employer, { subject: "Hi", body: "Nobody can receive this one.", candidateProfileIds: [no.id] }), "VALIDATION_FAILED");
    await expectApiError(sendOutreach(yes.user, { subject: "Hi there", body: "Candidates cannot send outreach.", candidateProfileIds: [yes.id] }), "FORBIDDEN");
    expect((await reachableCandidates(employer, "Sourcing sample")).some((c) => c.id === no.id)).toBe(false);
  });

  it("sends a queued batch once, to whoever still accepts contact", async () => {
    const employer = await asUser("employer@demo.talentra.test");
    const yes = await candidate();
    const batch = await db.outreachBatch.create({ data: { senderId: employer.id, subject: "Queued", body: "Queued by an approved agent run.", status: "queued", recipients: { create: [{ candidateProfileId: yes.id }] } } });
    await expectApiError(sendQueuedBatch(await asUser("recruiter@demo.talentra.test"), batch.id), "NOT_FOUND");
    expect(await sendQueuedBatch(employer, batch.id)).toMatchObject({ sent: 1, skipped: 0 });
    await expectApiError(sendQueuedBatch(employer, batch.id), "INVALID_TRANSITION");
  });
});
