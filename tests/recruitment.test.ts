import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import { feedbackSchema, interviewCreateSchema, offerCreateSchema } from "@/lib/validation/recruitment";
import { applyToJob, changeApplicationStatus } from "@/server/applications";
import { addFeedback, candidateInterviews, listInterviews, scheduleInterview, updateInterview } from "@/server/interviews";
import { candidateOffers, createOffer, expireOffers, listOffers, withdrawOffer } from "@/server/offers";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

const HOUR = 3_600_000;
const tomorrow = () => new Date(Date.now() + 24 * HOUR);
const iv = (extra: Record<string, unknown> = {}) => interviewCreateSchema.parse({ title: "Technical round", mode: "video", scheduledAt: tomorrow().toISOString(), locationOrLink: "https://meet.example.test/abc", ...extra });
const offer = (extra: Record<string, unknown> = {}) => offerCreateSchema.parse({ title: "Software Engineer", salary: "8,50,000", expiresInDays: 7, ...extra });

async function newCandidate() {
  const { registerUser } = await import("@/server/auth-service");
  const email = uniqueEmail("hire");
  await registerUser({ accountType: "candidate", fullName: "Hiring Tester", email, password: "Correct-Horse-42", acceptTerms: true }, {});
  return asUser(email);
}

/** A fresh candidate's application to a published job of the demo employer that recruiter@ is assigned to. */
async function shortlistedApplication() {
  const employer = await asUser("employer@demo.talentra.test");
  const recruiter = await asUser("recruiter@demo.talentra.test");
  const cand = await newCandidate();
  const job = await db.jobRequirement.findFirstOrThrow({
    where: { organisationId: employer.organisationId!, status: "published", assignments: { some: { recruiterId: recruiter.id } } },
    select: { id: true, questions: { select: { id: true, type: true, options: true } } },
  });
  const answers = job.questions.map((q) => {
    const options = (q.options as string[] | null) ?? [];
    const answer = q.type === "yes_no" ? true : q.type === "number" ? 3 : q.type === "single_choice" ? options[0]! : q.type === "multi_choice" ? options.slice(0, 1) : "Test answer";
    return { questionId: q.id, answer };
  });
  const app = await applyToJob(cand, job.id, { answers });
  await changeApplicationStatus(employer, app.id, "shortlisted");
  return { employer, recruiter, cand, appId: app.id };
}

async function outsider() {
  const role = await db.role.findUniqueOrThrow({ where: { code: "employer" } });
  const org = await db.organisation.create({ data: { type: "employer", name: "Other Company", slug: `other-${Date.now()}${Math.random().toString(36).slice(2, 8)}` } });
  const u = await db.userAccount.create({ data: { email: uniqueEmail("other"), fullName: "Other Employer", passwordHash: await hashPassword("Sample-Passw0rd"), roleId: role.id } });
  await db.organisationMember.create({ data: { organisationId: org.id, userId: u.id, memberRole: "employer" } });
  return asUser(u.email);
}

describe("interviews", () => {
  it("schedules an interview, moves the candidate to Interview and tells them", async () => {
    const { recruiter, cand, appId } = await shortlistedApplication();
    const created = await scheduleInterview(recruiter, appId, iv());
    expect(created.round).toBe(1);
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).status).toBe("interview");
    expect(await db.notification.count({ where: { userId: cand.id, type: "interview.scheduled" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: created.id, action: "interview.scheduled" } })).toBe(1);
    expect((await candidateInterviews(cand)).map((i) => i.id)).toContain(created.id);
    // A second round is numbered on.
    expect((await scheduleInterview(recruiter, appId, iv({ title: "Manager round" }))).round).toBe(2);
    expect((await listInterviews(recruiter, "upcoming")).some((i) => i.id === created.id)).toBe(true);
  });

  it("refuses bad times, missing addresses, outside interviewers and unshortlisted candidates", async () => {
    const { employer, recruiter, appId } = await shortlistedApplication();
    await expectApiError(scheduleInterview(recruiter, appId, iv({ scheduledAt: new Date(Date.now() - HOUR).toISOString() })), "VALIDATION_FAILED");
    await expectApiError(scheduleInterview(recruiter, appId, iv({ mode: "in_person", locationOrLink: "" })), "VALIDATION_FAILED");
    const other = await outsider();
    await expectApiError(scheduleInterview(recruiter, appId, iv({ interviewerId: other.id })), "VALIDATION_FAILED");
    // Another company cannot see the application at all.
    await expectApiError(scheduleInterview(other, appId, iv()), "NOT_FOUND");
    await changeApplicationStatus(employer, appId, "rejected");
    await expectApiError(scheduleInterview(recruiter, appId, iv()), "INVALID_TRANSITION");
  });

  it("takes feedback once per person, only after the start, and never shows it to the candidate", async () => {
    const { employer, recruiter, cand, appId } = await shortlistedApplication();
    const { id } = await scheduleInterview(recruiter, appId, iv());
    const fb = feedbackSchema.parse({ rating: 4, recommendation: "yes", strengths: "Clear thinking", concerns: "" });
    await expectApiError(addFeedback(recruiter, id, fb), "INVALID_TRANSITION");
    await expectApiError(updateInterview(recruiter, id, { action: "complete" }), "INVALID_TRANSITION");
    await db.interview.update({ where: { id }, data: { scheduledAt: new Date(Date.now() - HOUR) } });
    await addFeedback(recruiter, id, fb);
    await expectApiError(addFeedback(recruiter, id, fb), "CONFLICT");
    await addFeedback(employer, id, feedbackSchema.parse({ rating: 2, recommendation: "no" }));
    expect((await db.interview.findUniqueOrThrow({ where: { id } })).status).toBe("completed");
    // The audit row carries the score, not the written notes.
    const row = await db.auditLog.findFirstOrThrow({ where: { entityId: id, action: "interview.feedback_added", actorId: recruiter.id } });
    expect(JSON.stringify(row.metadata)).not.toContain("Clear thinking");
    expect(Object.keys((await candidateInterviews(cand))[0]!)).not.toContain("feedback");
  });

  it("reschedules and cancels only scheduled interviews, telling the candidate", async () => {
    const { recruiter, cand, appId } = await shortlistedApplication();
    const { id } = await scheduleInterview(recruiter, appId, iv());
    await updateInterview(recruiter, id, { action: "reschedule", scheduledAt: new Date(Date.now() + 48 * HOUR) });
    await updateInterview(recruiter, id, { action: "cancel" });
    await expectApiError(updateInterview(recruiter, id, { action: "cancel" }), "INVALID_TRANSITION");
    expect(await db.notification.count({ where: { userId: cand.id, type: { in: ["interview.rescheduled", "interview.cancelled"] } } })).toBe(2);
  });
});

describe("offers", () => {
  async function interviewed() {
    const s = await shortlistedApplication();
    await scheduleInterview(s.recruiter, s.appId, iv());
    return s;
  }

  it("extends one offer at a time, and the candidate's acceptance closes it", async () => {
    const { employer, cand, appId } = await interviewed();
    const o = await createOffer(employer, appId, offer());
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).status).toBe("offered");
    expect(Number((await db.jobOffer.findUniqueOrThrow({ where: { id: o.id } })).salary)).toBe(850000);
    await expectApiError(createOffer(employer, appId, offer()), "INVALID_TRANSITION");
    expect(await db.notification.count({ where: { userId: cand.id, type: "offer.extended" } })).toBe(1);
    // The audit row does not carry the salary.
    expect(JSON.stringify((await db.auditLog.findFirstOrThrow({ where: { entityId: o.id } })).metadata)).not.toContain("850000");
    expect((await candidateOffers(cand)).map((x) => x.id)).toContain(o.id);
    await changeApplicationStatus(cand, appId, "joined");
    const after = await db.jobOffer.findUniqueOrThrow({ where: { id: o.id } });
    expect(after.status).toBe("accepted");
    expect(after.respondedAt).not.toBeNull();
    expect((await listOffers(employer)).find((x) => x.id === o.id)?.status).toBe("accepted");
  });

  it("refuses offers before an interview, to other companies, and with bad amounts", async () => {
    const { employer, appId } = await shortlistedApplication();
    await expectApiError(createOffer(employer, appId, offer()), "INVALID_TRANSITION");
    await expectApiError(createOffer(await outsider(), appId, offer()), "NOT_FOUND");
    expect(offerCreateSchema.safeParse({ title: "X role", salary: "-5" }).success).toBe(false);
    expect(offerCreateSchema.safeParse({ title: "X role", salary: "1.234" }).success).toBe(false);
  });

  it("withdraws an open offer and cancels the application", async () => {
    const { employer, cand, appId } = await interviewed();
    const o = await createOffer(employer, appId, offer());
    await withdrawOffer(employer, o.id);
    expect((await db.application.findUniqueOrThrow({ where: { id: appId } })).status).toBe("cancelled");
    await expectApiError(withdrawOffer(employer, o.id), "INVALID_TRANSITION");
    expect(await db.notification.count({ where: { userId: cand.id, type: "offer.withdrawn" } })).toBe(1);
  });

  it("expires an offer past its deadline, and the candidate can no longer accept it", async () => {
    const { employer, cand, appId } = await interviewed();
    const o = await createOffer(employer, appId, offer());
    await db.jobOffer.update({ where: { id: o.id }, data: { expiresAt: new Date(Date.now() - HOUR) } });
    await expectApiError(changeApplicationStatus(cand, appId, "joined"), "INVALID_TRANSITION");
    expect((await db.jobOffer.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("expired");
    expect(await expireOffers()).toBeGreaterThanOrEqual(0);
  });

  it("records a declined offer", async () => {
    const { employer, cand, appId } = await interviewed();
    const o = await createOffer(employer, appId, offer());
    await changeApplicationStatus(cand, appId, "offer_declined");
    expect((await db.jobOffer.findUniqueOrThrow({ where: { id: o.id } })).status).toBe("declined");
  });
});
