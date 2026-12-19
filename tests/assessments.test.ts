import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { SAMPLE_ASSESSMENTS } from "@/lib/assessments/catalogue";
import { latestResults, listAssessments, startAssessment, submitAssessment } from "@/server/assessments";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

async function candidate() {
  const { registerUser } = await import("@/server/auth-service");
  const email = uniqueEmail("assess");
  await registerUser({ accountType: "candidate", fullName: "Assessment Tester", email, password: "Correct-Horse-42", acceptTerms: true }, {});
  return asUser(email);
}

const sql = () => db.assessment.findFirstOrThrow({ where: { title: "SQL basics" }, select: { id: true } });
const key = SAMPLE_ASSESSMENTS.find((a) => a.title === "SQL basics")!.questions.map((q) => q.answer);

describe("sample assessment content", () => {
  it("has a valid answer for every question", () => {
    for (const a of SAMPLE_ASSESSMENTS) for (const q of a.questions) expect(q.answer).toBeLessThan(q.options.length);
  });
});

describe("assessments", () => {
  it("never sends the answers, scores on the server and shows the latest result", async () => {
    const c = await candidate();
    const { id } = await sql();
    const attempt = await startAssessment(c, id);
    expect(JSON.stringify(attempt.questions)).not.toContain('"answer"');
    const answers = key.map((a, i) => (i < 3 ? a : (a + 1) % 4));
    const r = await submitAssessment(c, id, { startedAt: attempt.startedAt, token: attempt.token, answers });
    expect(r).toMatchObject({ score: 50, correct: 3, total: 6 });
    expect((await latestResults(c.candidateProfileId!))[0]).toMatchObject({ title: "SQL basics", score: 50 });
    expect((await listAssessments(c)).find((a) => a.id === id)?.availableFrom).not.toBeNull();
  });

  it("allows one attempt in 30 days, and refuses replays, forged tokens and late answers", async () => {
    const c = await candidate();
    const { id } = await sql();
    const a = await startAssessment(c, id);
    await expectApiError(submitAssessment(c, id, { startedAt: a.startedAt, token: "forged-token-value", answers: key }), "VALIDATION_FAILED");
    await expectApiError(submitAssessment(c, id, { startedAt: a.startedAt + 1, token: a.token, answers: key }), "VALIDATION_FAILED");
    await expectApiError(submitAssessment(c, id, { startedAt: a.startedAt, token: a.token, answers: key.slice(1) }), "VALIDATION_FAILED");
    expect((await submitAssessment(c, id, { startedAt: a.startedAt, token: a.token, answers: key })).score).toBe(100);
    await expectApiError(submitAssessment(c, id, { startedAt: a.startedAt, token: a.token, answers: key }), "CONFLICT");
    await expectApiError(startAssessment(c, id), "CONFLICT");
    // Another candidate's token does not work for this candidate.
    const other = await candidate();
    await expectApiError(submitAssessment(other, id, { startedAt: a.startedAt, token: a.token, answers: key }), "VALIDATION_FAILED");
  });

  it("refuses an attempt after the time limit", async () => {
    const c = await candidate();
    const { id } = await sql();
    const a = await startAssessment(c, id);
    const { createHmac } = await import("node:crypto");
    const { env } = await import("@/lib/env");
    const old = a.startedAt - 30 * 60_000;
    const token = createHmac("sha256", env.SESSION_SECRET).update(`assessment:${c.candidateProfileId}:${id}:${old}`).digest("base64url");
    await expectApiError(submitAssessment(c, id, { startedAt: old, token, answers: key }), "VALIDATION_FAILED");
  });

  it("is for candidates only", async () => {
    await expectApiError(listAssessments(await asUser("employer@demo.talentra.test")), "FORBIDDEN");
  });
});
