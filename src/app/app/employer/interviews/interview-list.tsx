"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MoreHorizontal, Star } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

type Feedback = { authorId: string; author: string; rating: number; recommendation: string; strengths: string | null; concerns: string | null };
type Row = { id: string; round: number; title: string; mode: string; scheduledAt: string; durationMinutes: number; locationOrLink: string | null; status: string; interviewer: string | null; candidate: string; job: string; jobId: string; feedback: Feedback[] };

const MODE = { in_person: "In person", video: "Video call", phone: "Phone" } as Record<string, string>;
const STATUS_TONE = { scheduled: "info", completed: "success", cancelled: "neutral", no_show: "warning" } as const;
const STATUS = { scheduled: "Scheduled", completed: "Done", cancelled: "Cancelled", no_show: "Missed" } as Record<string, string>;
const REC = { strong_yes: "Strong yes", yes: "Yes", neutral: "Neutral", no: "No", strong_no: "Strong no" } as Record<string, string>;
const fmt = (iso: string) => new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

export function InterviewList({ rows, userId }: { rows: Row[]; userId: string }) {
  const router = useRouter();
  const [feedbackFor, setFeedbackFor] = useState<Row | null>(null);
  const [reschedule, setReschedule] = useState<Row | null>(null);
  // Read once when the list mounts; the server refuses early actions anyway.
  const [now] = useState(() => Date.now());

  async function act(row: Row, action: "complete" | "cancel" | "no_show") {
    try {
      await api(`/api/interviews/${row.id}`, { method: "PATCH", body: { action } });
      toast.success(action === "cancel" ? "Interview cancelled; the candidate was told" : "Interview updated");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update the interview");
    }
  }

  return (
    <div className="space-y-3">
      {rows.map((r) => {
        const started = new Date(r.scheduledAt).getTime() <= now;
        const mine = r.feedback.some((f) => f.authorId === userId);
        return (
          <Card key={r.id} className="p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium">{r.candidate} <span className="font-normal text-fg-muted">· {r.title} (round {r.round})</span></p>
                <p className="mt-0.5 text-[13px] text-fg-muted">
                  <Link href={`/app/employer/pipeline?job=${r.jobId}`} className="hover:underline">{r.job}</Link> · {fmt(r.scheduledAt)} · {r.durationMinutes} min · {MODE[r.mode]}
                  {r.interviewer && <> · with {r.interviewer}</>}
                </p>
                {r.locationOrLink && <p className="mt-0.5 truncate text-xs text-fg-subtle">{r.locationOrLink}</p>}
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={STATUS_TONE[r.status as keyof typeof STATUS_TONE] ?? "neutral"}>{STATUS[r.status] ?? r.status}</Badge>
                {r.status !== "cancelled" && started && !mine && <Button size="sm" variant="secondary" onClick={() => setFeedbackFor(r)}>Add feedback</Button>}
                {r.status === "scheduled" && (
                  <Menu>
                    <MenuTrigger asChild><Button variant="ghost" size="icon-sm" aria-label={`Actions for ${r.candidate}`}><MoreHorizontal /></Button></MenuTrigger>
                    <MenuContent>
                      {!started && <MenuItem onSelect={() => setReschedule(r)}>Reschedule…</MenuItem>}
                      {started && <MenuItem onSelect={() => act(r, "complete")}>Mark as done</MenuItem>}
                      {started && <MenuItem onSelect={() => act(r, "no_show")}>Candidate did not attend</MenuItem>}
                      <MenuItem destructive onSelect={() => act(r, "cancel")}>Cancel interview</MenuItem>
                    </MenuContent>
                  </Menu>
                )}
              </div>
            </div>
            {r.feedback.length > 0 && (
              <ul className="mt-3 space-y-2 border-t border-line pt-3">
                {r.feedback.map((f) => (
                  <li key={f.authorId} className="text-[13px]">
                    <p className="flex items-center gap-2 font-medium">{f.author}<span className="flex items-center gap-0.5 text-warning-700">{Array.from({ length: f.rating }, (_, i) => <Star key={i} className="size-3 fill-current" />)}</span><Badge tone={f.recommendation.includes("yes") ? "success" : f.recommendation.includes("no") ? "danger" : "neutral"}>{REC[f.recommendation]}</Badge></p>
                    {f.strengths && <p className="mt-0.5 text-fg-muted"><span className="font-medium text-fg">Strengths:</span> {f.strengths}</p>}
                    {f.concerns && <p className="mt-0.5 text-fg-muted"><span className="font-medium text-fg">Concerns:</span> {f.concerns}</p>}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        );
      })}
      {feedbackFor && <FeedbackDialog row={feedbackFor} onClose={() => setFeedbackFor(null)} />}
      {reschedule && <RescheduleDialog row={reschedule} onClose={() => setReschedule(null)} />}
    </div>
  );
}

function FeedbackDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ rating: "3", recommendation: "neutral", strengths: "", concerns: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/interviews/${row.id}/feedback`, { method: "POST", body: { ...f, rating: Number(f.rating) } });
      toast.success("Feedback saved");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not save feedback");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Feedback on ${row.candidate}`} description="Visible to the hiring team only, never to the candidate. You can give feedback once.">
        <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Rating" htmlFor="fb-r"><Select id="fb-r" value={f.rating} onChange={(e) => setF({ ...f, rating: e.target.value })}>{[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} of 5</option>)}</Select></Field>
          <Field label="Recommendation" htmlFor="fb-rec"><Select id="fb-rec" value={f.recommendation} onChange={(e) => setF({ ...f, recommendation: e.target.value })}>{Object.entries(REC).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Strengths" htmlFor="fb-s" className="sm:col-span-2"><Textarea id="fb-s" rows={3} maxLength={2000} value={f.strengths} onChange={(e) => setF({ ...f, strengths: e.target.value })} /></Field>
          <Field label="Concerns" htmlFor="fb-c" className="sm:col-span-2"><Textarea id="fb-c" rows={3} maxLength={2000} value={f.concerns} onChange={(e) => setF({ ...f, concerns: e.target.value })} /></Field>
          <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Save feedback"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function RescheduleDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const router = useRouter();
  const d = new Date(row.scheduledAt);
  const pad = (n: number) => String(n).padStart(2, "0");
  const [at, setAt] = useState(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/interviews/${row.id}`, { method: "PATCH", body: { action: "reschedule", scheduledAt: new Date(at).toISOString() } });
      toast.success("Interview moved; the candidate was told");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not reschedule");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Reschedule the interview with ${row.candidate}`}>
        <form onSubmit={submit} className="space-y-3">
          <Field label="New date and time" htmlFor="rs-at"><Input id="rs-at" type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} required /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy}>{busy ? "Saving…" : "Reschedule"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
