"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Bookmark, BookmarkCheck, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api, ApiClientError } from "@/lib/api/client";
import { buildAnswers, type AnswerDraft } from "@/lib/applications/answers";

type Question = { id: string; prompt: string; type: string; options: string[] | null; isRequired: boolean };
type Resume = { id: string; label: string; version: number; isPrimary: boolean };
type Draft = AnswerDraft;


export function ApplyPanel({ jobId, canApply, saved: initialSaved, resumes, questions }: { jobId: string; canApply: boolean; saved: boolean; resumes: Resume[]; questions: Question[] }) {
  const router = useRouter();
  const [saved, setSaved] = useState(initialSaved);
  const [savePending, setSavePending] = useState(false);
  const [resumeId, setResumeId] = useState(resumes[0]?.id ?? "");
  const [coverNote, setCoverNote] = useState("");
  const [answers, setAnswers] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  if (!canApply) {
    return (
      <Card><CardBody className="text-sm text-fg-muted">Only candidate accounts can apply to jobs.</CardBody></Card>
    );
  }

  async function toggleSave() {
    setSavePending(true);
    try {
      await api(`/api/jobs/${jobId}/bookmark`, { method: saved ? "DELETE" : "PUT" });
      setSaved(!saved);
      toast.success(saved ? "Removed from saved jobs" : "Saved for later");
    } catch {
      toast.error("Could not update saved jobs");
    } finally {
      setSavePending(false);
    }
  }

  function focusFirstError(errs: Record<string, string>) {
    const first = questions.find((q) => errs[`answers.${q.id}`]);
    const el = first && document.getElementById(`q-${first.id}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      el.focus({ preventScroll: true });
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const { answers: payload, errors: local } = buildAnswers(questions, answers);
    setErrors(local);
    if (Object.keys(local).length) {
      focusFirstError(local);
      return;
    }

    setSubmitting(true);
    try {
      await api(`/api/jobs/${jobId}/applications`, {
        method: "POST",
        body: {
          resumeId: resumeId || undefined,
          coverNote: coverNote.trim() || undefined,
          answers: payload,
        },
      });
      toast.success("Application sent. Good luck!");
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrors(err.fieldErrors);
        focusFirstError(err.fieldErrors);
        toast.error(err.message);
      } else toast.error("Could not submit your application");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Apply for this role"
        action={
          <Button variant="ghost" size="icon-sm" onClick={toggleSave} disabled={savePending} aria-pressed={saved} aria-label={saved ? "Remove from saved jobs" : "Save job"}>
            {saved ? <BookmarkCheck className="text-brand-600" /> : <Bookmark />}
          </Button>
        }
      />
      <CardBody>
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
          <Field label="Resume" htmlFor="resume" hint={resumes.length === 0 ? "You have no resume yet. Your profile will be shared instead." : undefined}>
            {resumes.length > 0 ? (
              <Select id="resume" value={resumeId} onChange={(e) => setResumeId(e.target.value)}>
                {resumes.map((r) => <option key={r.id} value={r.id}>{r.label} (v{r.version}){r.isPrimary ? " · primary" : ""}</option>)}
              </Select>
            ) : (
              <Link href="/app/profile" className="text-[13px] font-medium text-brand-700 hover:underline">Complete your profile</Link>
            )}
          </Field>
          {questions.map((q) => {
            const key = `answers.${q.id}`;
            const id = `q-${q.id}`;
            const current = answers[q.id];
            const text = typeof current === "string" ? current : "";
            const common = { id, "aria-invalid": !!errors[key], "aria-describedby": errors[key] ? `${id}-error` : undefined, value: text, onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setAnswers((a) => ({ ...a, [q.id]: e.target.value })) };
            const picked = Array.isArray(current) ? current : [];
            return (
              <Field key={q.id} label={q.prompt} htmlFor={id} required={q.isRequired} error={errors[key]}>
                {q.type === "multi_choice" && q.options ? (
                  <div id={id} tabIndex={-1} role="group" aria-describedby={errors[key] ? `${id}-error` : undefined} className="flex flex-col gap-2 rounded-md outline-none">
                    {q.options.map((o) => (
                      <label key={o} className="flex items-center gap-2 text-sm text-fg">
                        <Checkbox
                          checked={picked.includes(o)}
                          onChange={(e) => setAnswers((a) => {
                            const prev = Array.isArray(a[q.id]) ? (a[q.id] as string[]) : [];
                            return { ...a, [q.id]: e.target.checked ? [...prev, o] : prev.filter((x) => x !== o) };
                          })}
                        />
                        {o}
                      </label>
                    ))}
                  </div>
                ) : q.type === "single_choice" && q.options ? (
                  <Select {...common}><option value="">Select…</option>{q.options.map((o) => <option key={o} value={o}>{o}</option>)}</Select>
                ) : q.type === "yes_no" ? (
                  <Select {...common}><option value="">Select…</option><option value="yes">Yes</option><option value="no">No</option></Select>
                ) : q.type === "long_text" ? (
                  <Textarea {...common} rows={3} maxLength={5000} />
                ) : (
                  <Input {...common} type={q.type === "number" ? "number" : "text"} />
                )}
              </Field>
            );
          })}
          <Field label="Note to the employer" htmlFor="coverNote" hint="Optional · up to 3,000 characters">
            <Textarea id="coverNote" rows={4} maxLength={3000} value={coverNote} onChange={(e) => setCoverNote(e.target.value)} />
          </Field>
          <Button type="submit" variant="accent" size="lg" loading={submitting}><Send /> Submit application</Button>
          <p className="text-xs text-fg-muted">Your profile and selected resume will be shared with this employer and its assigned recruiters.</p>
        </form>
      </CardBody>
    </Card>
  );
}
