import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { jobUpsertSchema } from "@/lib/validation/jobs";
import { applyToJob, changeApplicationStatus } from "@/server/applications";
import { changeJobState, createJob } from "@/server/employer-jobs";
import { asUser, expectApiError } from "./helpers";

/** A published job in the employer's organisation, assigned to recruiter@, plus valid answers to its questions. */
async function freshJobFor(candidateProfileId: string) {
  const employer = await asUser("employer@demo.talentra.test");
  const recruiter = await asUser("recruiter@demo.talentra.test");
  const job = await db.jobRequirement.findFirstOrThrow({
    where: {
      organisationId: employer.organisationId!,
      status: "published",
      assignments: { some: { recruiterId: recruiter.id } },
      applications: { none: { candidateProfileId } },
    },
    select: { id: true, questions: { select: { id: true, type: true, options: true } } },
  });
  const answers = job.questions.map((q) => {
    const options = (q.options as string[] | null) ?? [];
    const answer =
      q.type === "yes_no" ? true : q.type === "number" ? 3 : q.type === "single_choice" ? options[0]! : q.type === "multi_choice" ? options.slice(0, 1) : "Test answer";
    return { questionId: q.id, answer };
  });
  return { id: job.id, answers };
}
/** A fresh candidate so tests do not depend on the demo candidate's existing applications. */
async function newCandidate() {
  const { registerUser } = await import("@/server/auth-service");
  const email = `apply.${Date.now()}.${Math.floor(Math.random() * 1e6)}@example.test`;
  await registerUser({ accountType: "candidate", fullName: "Apply Tester", email, password: "Correct-Horse-42", acceptTerms: true }, {});
  return asUser(email);
}

describe("applying", () => {
  it("creates the application with history, notifications and an audit row", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    const app = await applyToJob(cand, job.id, { answers: job.answers });

    expect((await db.application.findUniqueOrThrow({ where: { id: app.id } })).status).toBe("applied");
    expect(await db.applicationStatusHistory.count({ where: { applicationId: app.id } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: app.id, action: "application.submitted" } })).toBe(1);
    const employer = await asUser("employer@demo.talentra.test");
    expect(await db.notification.count({ where: { userId: employer.id, createdAt: { gte: new Date(Date.now() - 60_000) } } })).toBeGreaterThan(0);
  });

  it("rejects a second application to the same job", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    await applyToJob(cand, job.id, { answers: job.answers });
    await expectApiError(applyToJob(cand, job.id, { answers: job.answers }), "CONFLICT");
  });

  it("only lets candidates apply, and only to published jobs", async () => {
    const recruiter = await asUser("recruiter@demo.talentra.test");
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    await expectApiError(applyToJob(recruiter, job.id, { answers: job.answers }), "FORBIDDEN");

    const draft = await db.jobRequirement.findFirst({ where: { status: "draft" }, select: { id: true } });
    if (draft) await expectApiError(applyToJob(cand, draft.id, { answers: [] }), "NOT_FOUND");
  });

  it("rejects answers of the wrong type", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    if (job.answers.length === 0) return;
    const wrong = job.answers.map((a) => ({ ...a, answer: typeof a.answer === "boolean" ? "yes" : typeof a.answer === "number" ? "three" : Array.isArray(a.answer) ? ["Not an option"] : 42 }));
    await expectApiError(applyToJob(cand, job.id, { answers: wrong }), "VALIDATION_FAILED");
  });

  it("refuses another candidate's resume", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    const foreign = await db.resume.findFirstOrThrow({ where: { candidateProfileId: { not: cand.candidateProfileId! } }, select: { id: true } });
    await expectApiError(applyToJob(cand, job.id, { resumeId: foreign.id, answers: job.answers }), "VALIDATION_FAILED");
  });
});

describe("apply form answers", () => {
  it("are accepted by the server for every question type an employer can create", async () => {
    const { buildAnswers } = await import("@/lib/applications/answers");
    const employer = await asUser("employer@demo.talentra.test");
    const [emp, work, skill] = await Promise.all([
      db.employmentType.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      db.workType.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      db.skill.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
    ]);
    const job = await createJob(
      employer,
      jobUpsertSchema.parse({
        title: "Typed questions test", description: "A fictional job used to test every screening question type. ".repeat(2),
        employmentTypeId: emp.id, workTypeId: work.id, positions: 1, experienceMinYears: 0, skillIds: [skill.id],
        questions: [
          { prompt: "Can you relocate to Chennai?", type: "yes_no" },
          { prompt: "Years of automation experience?", type: "number" },
          { prompt: "Preferred approach?", type: "single_choice", options: ["Manual", "Automated"] },
          { prompt: "Tell us about a bug you found.", type: "long_text" },
        ],
      }),
    );
    await changeJobState(employer, job.id, "publish");
    const questions = await db.jobQuestion.findMany({ where: { jobRequirementId: job.id }, orderBy: { sortOrder: "asc" }, select: { id: true, type: true, isRequired: true } });

    // Exactly what the form holds: strings from selects and inputs.
    const drafts = Object.fromEntries(questions.map((q, i) => [q.id, ["yes", "3", "Automated", "A race condition at checkout."][i]!]));
    const { answers, errors } = buildAnswers(questions, drafts);
    expect(errors).toEqual({});
    expect(answers.map((a) => a.answer)).toEqual([true, 3, "Automated", "A race condition at checkout."]);

    const cand = await newCandidate();
    const app = await applyToJob(cand, job.id, { answers });
    expect(await db.applicationAnswer.count({ where: { applicationId: app.id } })).toBe(4);

    // A non-numeric number answer is caught before it reaches the server.
    expect(buildAnswers(questions, { ...drafts, [questions[1]!.id]: "three" }).errors).toHaveProperty(`answers.${questions[1]!.id}`, "Enter a number");
  });
});

describe("pipeline transitions", () => {
  it("moves through the state machine and records a shortlist entry", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    const app = await applyToJob(cand, job.id, { answers: job.answers });
    const employer = await asUser("employer@demo.talentra.test");

    await changeApplicationStatus(employer, app.id, "shortlisted", "Strong match");
    expect(await db.shortlistEntry.count({ where: { jobRequirementId: job.id, candidateProfileId: cand.candidateProfileId! } })).toBe(1);

    const recruiter = await asUser("recruiter@demo.talentra.test"); // assigned to this job
    await changeApplicationStatus(recruiter, app.id, "interview");
    const history = await db.applicationStatusHistory.findMany({ where: { applicationId: app.id }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] });
    expect(history.map((h) => h.toStatus)).toEqual(["applied", "shortlisted", "interview"]);
    expect(await db.auditLog.count({ where: { entityId: app.id, action: "application.status_changed" } })).toBe(2);
  });

  it("rejects an invalid jump", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    const app = await applyToJob(cand, job.id, { answers: job.answers });
    const employer = await asUser("employer@demo.talentra.test");
    await expectApiError(changeApplicationStatus(employer, app.id, "joined"), "INVALID_TRANSITION");
  });

  it("hides the application from a recruiter who is not assigned to the job", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    const app = await applyToJob(cand, job.id, { answers: job.answers });
    const other = await asUser("recruiter1-2@demo.talentra.test"); // same company, not assigned
    await expectApiError(changeApplicationStatus(other, app.id, "shortlisted"), "NOT_FOUND");
  });

  it("lets the candidate withdraw but not shortlist themselves", async () => {
    const cand = await newCandidate();
    const job = await freshJobFor(cand.candidateProfileId!);
    const app = await applyToJob(cand, job.id, { answers: job.answers });
    await expectApiError(changeApplicationStatus(cand, app.id, "shortlisted"), "FORBIDDEN");
    await changeApplicationStatus(cand, app.id, "withdrawn");
    expect((await db.application.findUniqueOrThrow({ where: { id: app.id } })).status).toBe("withdrawn");
  });
});

describe("job posting", () => {
  it("creates a draft, publishes it and audits both steps", async () => {
    const employer = await asUser("employer@demo.talentra.test");
    const [emp, work, skills] = await Promise.all([
      db.employmentType.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      db.workType.findFirstOrThrow({ where: { isActive: true }, select: { id: true } }),
      db.skill.findMany({ take: 3, select: { id: true } }),
    ]);
    const input = jobUpsertSchema.parse({
      title: "Senior Data Engineer (test)",
      description: "Build and operate data pipelines for analytics products. ".repeat(3),
      employmentTypeId: emp.id,
      workTypeId: work.id,
      positions: 2,
      experienceMinYears: 4,
      experienceMaxYears: 8,
      salaryMin: 1800000,
      salaryMax: 2800000,
      skillIds: skills.map((s) => s.id),
    });
    const job = await createJob(employer, input);
    expect(job.status).toBe("draft");

    const published = await changeJobState(employer, job.id, "publish");
    expect(published.status).toBe("published");
    expect(published.publishedAt).not.toBeNull();
    await expectApiError(changeJobState(employer, job.id, "publish"), "INVALID_TRANSITION");
    expect(await db.auditLog.count({ where: { entityId: job.id } })).toBeGreaterThanOrEqual(2);
  });

  it("does not let an employer manage another company's job", async () => {
    const employer = await asUser("employer@demo.talentra.test");
    const foreign = await db.jobRequirement.findFirstOrThrow({ where: { organisationId: { not: employer.organisationId! } }, select: { id: true } });
    await expectApiError(changeJobState(employer, foreign.id, "close"), "NOT_FOUND");
  });

  it("validates salary and experience ranges and choice questions", () => {
    const base = { title: "Role", description: "x".repeat(60), employmentTypeId: crypto.randomUUID(), workTypeId: crypto.randomUUID(), positions: 1, experienceMinYears: 5, skillIds: [crypto.randomUUID()] };
    expect(jobUpsertSchema.safeParse({ ...base, salaryMin: 20, salaryMax: 10 }).success).toBe(false);
    expect(jobUpsertSchema.safeParse({ ...base, experienceMaxYears: 2 }).success).toBe(false);
    expect(jobUpsertSchema.safeParse({ ...base, questions: [{ prompt: "Pick one please", type: "single_choice", options: ["Only"] }] }).success).toBe(false);
    expect(jobUpsertSchema.safeParse(base).success).toBe(true);
  });
});
