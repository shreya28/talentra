"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Clock } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { api, ApiClientError } from "@/lib/api/client";

type Attempt = { startedAt: number; token: string; durationMin: number; questions: { prompt: string; options: string[] }[] };
type Result = { score: number; maxScore: number; correct: number; total: number };

export function AssessmentRunner({ id, durationMin }: { id: string; durationMin: number }) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [answers, setAnswers] = useState<(number | null)[]>([]);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [left, setLeft] = useState(durationMin * 60);
  const submitted = useRef(false);

  async function start() {
    setBusy(true);
    try {
      const a = await api<Attempt>(`/api/assessments/${id}/start`, { method: "POST" });
      setAttempt(a);
      setAnswers(a.questions.map(() => null));
      setLeft(a.durationMin * 60);
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not start");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (!attempt || submitted.current) return;
    submitted.current = true;
    setBusy(true);
    try {
      setResult(await api<Result>(`/api/assessments/${id}/submit`, { method: "POST", body: { startedAt: attempt.startedAt, token: attempt.token, answers } }));
    } catch (e) {
      submitted.current = false;
      toast.error(e instanceof ApiClientError ? e.message : "Could not submit");
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!attempt || result) return;
    const t = setInterval(() => {
      const remaining = Math.max(0, Math.round((attempt.startedAt + attempt.durationMin * 60_000 - Date.now()) / 1000));
      setLeft(remaining);
      if (remaining === 0) { clearInterval(t); void submit(); }
    }, 1000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- submit reads the latest answers through state at the moment time runs out
  }, [attempt, result]);

  if (result) {
    return (
      <Card className="max-w-xl p-6">
        <p className="text-sm text-fg-muted">Your score</p>
        <p className="font-display text-4xl font-semibold tabular">{result.score}%</p>
        <p className="mt-1 text-[13px] text-fg-muted">{result.correct} of {result.total} correct. Hiring teams who can see your profile see this score.</p>
        <Button className="mt-4" size="sm" variant="secondary" asChild><Link href="/app/assessments">Back to assessments</Link></Button>
      </Card>
    );
  }
  if (!attempt) {
    return (
      <Card className="max-w-xl p-6">
        <p className="text-sm">You have <b>{durationMin} minutes</b> once you start. Unanswered questions count as wrong, and the test submits itself when time runs out. You can take it again after 30 days.</p>
        <Button className="mt-4" onClick={start} disabled={busy}>{busy ? "Starting…" : "Start"}</Button>
      </Card>
    );
  }
  const mm = String(Math.floor(left / 60)).padStart(2, "0");
  const ss = String(left % 60).padStart(2, "0");
  return (
    <div className="max-w-2xl space-y-4">
      <p className="sticky top-14 z-10 flex w-fit items-center gap-1.5 rounded-md bg-surface px-3 py-1.5 text-sm font-medium shadow-xs ring-1 ring-line" aria-live="polite"><Clock className="size-4" />{mm}:{ss} left</p>
      {attempt.questions.map((q, i) => (
        <Card key={i} className="p-4">
          <fieldset>
            <legend className="text-sm font-medium">{i + 1}. {q.prompt}</legend>
            <div className="mt-2 space-y-1.5">
              {q.options.map((o, j) => (
                <label key={j} className="flex cursor-pointer items-start gap-2 rounded-md px-2 py-1.5 text-[13px] hover:bg-ink-50">
                  <input type="radio" name={`q${i}`} checked={answers[i] === j} onChange={() => setAnswers((a) => a.map((x, k) => (k === i ? j : x)))} className="mt-0.5 accent-brand-600" />
                  {o}
                </label>
              ))}
            </div>
          </fieldset>
        </Card>
      ))}
      <div className="flex items-center justify-between">
        <p className="text-[13px] text-fg-muted">{answers.filter((a) => a !== null).length} of {answers.length} answered</p>
        <Button onClick={submit} disabled={busy}>{busy ? "Submitting…" : "Submit"}</Button>
      </div>
    </div>
  );
}
