import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { env } from "@/lib/env";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import type { SessionUser } from "@/lib/auth/session";
import type { Question } from "@/lib/assessments/catalogue";

const DAY = 86_400_000;
/** One attempt per assessment in this many days, so answers cannot be found by repeated tries. */
export const RETAKE_DAYS = 30;
/** Allowance for network delay on top of the time limit. */
const GRACE_MS = 60_000;

function own(user: SessionUser) {
  if (!user.candidateProfileId) throw forbidden("Only candidates take assessments.");
  return user.candidateProfileId;
}

const sign = (profileId: string, assessmentId: string, startedAt: number) =>
  createHmac("sha256", env.SESSION_SECRET).update(`assessment:${profileId}:${assessmentId}:${startedAt}`).digest("base64url");

async function lastAttempt(profileId: string, assessmentId: string) {
  return db.candidateAssessment.findFirst({ where: { candidateProfileId: profileId, assessmentId }, orderBy: { completedAt: "desc" }, select: { score: true, completedAt: true } });
}

const nextAvailable = (completedAt: Date | undefined) => (completedAt ? new Date(completedAt.getTime() + RETAKE_DAYS * DAY) : null);

/** Active assessments with the candidate's latest score and when they may take each again. */
export async function listAssessments(user: SessionUser) {
  const profileId = own(user);
  const [assessments, results] = await Promise.all([
    db.assessment.findMany({ where: { isActive: true }, orderBy: { title: "asc" }, select: { id: true, title: true, skillArea: true, description: true, durationMin: true, maxScore: true, questions: true } }),
    db.candidateAssessment.findMany({ where: { candidateProfileId: profileId }, orderBy: { completedAt: "desc" }, select: { assessmentId: true, score: true, completedAt: true } }),
  ]);
  return assessments
    .filter((a) => Array.isArray(a.questions) && a.questions.length > 0)
    .map((a) => {
      const last = results.find((r) => r.assessmentId === a.id);
      const next = nextAvailable(last?.completedAt);
      return { id: a.id, title: a.title, skillArea: a.skillArea, description: a.description, durationMin: a.durationMin, questionCount: (a.questions as unknown[]).length, lastScore: last?.score ?? null, lastAt: last?.completedAt ?? null, availableFrom: next && next.getTime() > Date.now() ? next : null };
    });
}

/** Starts an attempt: the questions without their answers, and a signed start time. */
export async function startAssessment(user: SessionUser, assessmentId: string) {
  const profileId = own(user);
  const a = await db.assessment.findFirst({ where: { id: assessmentId, isActive: true }, select: { id: true, title: true, durationMin: true, questions: true } });
  const questions = (a?.questions ?? null) as Question[] | null;
  if (!a || !Array.isArray(questions) || questions.length === 0) throw notFound("Assessment");
  const next = nextAvailable((await lastAttempt(profileId, a.id))?.completedAt);
  if (next && next.getTime() > Date.now()) throw new ApiError("CONFLICT", `You can take this assessment again from ${next.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}.`);
  const startedAt = Date.now();
  return {
    id: a.id, title: a.title, durationMin: a.durationMin ?? 10, startedAt, token: sign(profileId, a.id, startedAt),
    questions: questions.map((q) => ({ prompt: q.prompt, options: q.options })),
  };
}

/** Scores an attempt on the server. Only the score is returned, never which answers were right. */
export async function submitAssessment(user: SessionUser, assessmentId: string, input: { startedAt: number; token: string; answers: (number | null)[] }) {
  const profileId = own(user);
  const expected = Buffer.from(sign(profileId, assessmentId, input.startedAt));
  const given = Buffer.from(input.token);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) throw new ApiError("VALIDATION_FAILED", "This attempt is not valid. Start the assessment again.");
  return db.$transaction(async (tx) => {
    const a = await tx.assessment.findFirst({ where: { id: assessmentId, isActive: true }, select: { id: true, durationMin: true, maxScore: true, questions: true } });
    const questions = (a?.questions ?? null) as Question[] | null;
    if (!a || !Array.isArray(questions)) throw notFound("Assessment");
    if (Date.now() - input.startedAt > (a.durationMin ?? 10) * 60_000 + GRACE_MS) throw new ApiError("VALIDATION_FAILED", "Time ran out for this attempt. Start the assessment again.");
    if (input.answers.length !== questions.length) throw new ApiError("VALIDATION_FAILED", "Answer the questions shown", [{ path: "answers", message: "Wrong number of answers" }]);
    // One attempt per start, and the 30-day rule, checked again inside the transaction.
    const last = await tx.candidateAssessment.findFirst({ where: { candidateProfileId: profileId, assessmentId: a.id }, orderBy: { completedAt: "desc" }, select: { completedAt: true } });
    if (last && (last.completedAt.getTime() >= input.startedAt || last.completedAt.getTime() + RETAKE_DAYS * DAY > Date.now())) throw new ApiError("CONFLICT", "This attempt was already scored.");
    const correct = questions.reduce((n, q, i) => n + (input.answers[i] === q.answer ? 1 : 0), 0);
    const score = Math.round((correct / questions.length) * a.maxScore);
    const row = await tx.candidateAssessment.create({ data: { candidateProfileId: profileId, assessmentId: a.id, score, completedAt: new Date() }, select: { id: true } });
    await audit({ actor: user, action: "assessment.completed", entityType: "assessment", entityId: a.id, metadata: { score } }, tx);
    return { id: row.id, score, maxScore: a.maxScore, correct, total: questions.length };
  });
}

/** Latest result per assessment, for the candidate's profile as hiring teams see it. */
export async function latestResults(candidateProfileId: string) {
  const rows = await db.candidateAssessment.findMany({ where: { candidateProfileId }, orderBy: { completedAt: "desc" }, select: { assessmentId: true, score: true, completedAt: true, assessment: { select: { title: true, maxScore: true } } } });
  const seen = new Set<string>();
  return rows.filter((r) => (seen.has(r.assessmentId) ? false : (seen.add(r.assessmentId), true))).map((r) => ({ title: r.assessment.title, score: r.score, maxScore: r.assessment.maxScore, completedAt: r.completedAt }));
}
