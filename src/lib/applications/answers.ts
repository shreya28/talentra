/**
 * Converts what a candidate typed or picked in the apply form into the value type the server
 * expects for each screening question. Shared by the form and its tests.
 */
export type AnswerDraft = string | string[];
export type AnswerValue = string | string[] | number | boolean;
export type QuestionShape = { id: string; type: string; isRequired: boolean };

export const isEmptyDraft = (v: AnswerDraft | undefined) => (Array.isArray(v) ? v.length === 0 : !v?.trim());

export function toAnswer(q: QuestionShape, v: AnswerDraft): AnswerValue | { error: string } {
  if (q.type === "multi_choice") return Array.isArray(v) ? v : [v];
  const s = Array.isArray(v) ? v.join(", ") : v.trim();
  if (q.type === "yes_no") return s === "yes";
  if (q.type === "number") {
    const n = Number(s);
    return Number.isFinite(n) ? n : { error: "Enter a number" };
  }
  return s;
}

/** Builds the API payload and per-question errors from the form state. */
export function buildAnswers(questions: QuestionShape[], drafts: Record<string, AnswerDraft>) {
  const errors: Record<string, string> = {};
  const answers: { questionId: string; answer: AnswerValue }[] = [];
  for (const q of questions) {
    const v = drafts[q.id];
    if (isEmptyDraft(v)) {
      if (q.isRequired) errors[`answers.${q.id}`] = "This question is required";
      continue;
    }
    const answer = toAnswer(q, v!);
    if (typeof answer === "object" && !Array.isArray(answer)) errors[`answers.${q.id}`] = answer.error;
    else answers.push({ questionId: q.id, answer });
  }
  return { answers, errors };
}
