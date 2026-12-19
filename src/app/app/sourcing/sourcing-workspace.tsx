"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { CandidatePicker, type Pick } from "./candidate-picker";

type Row = { id: string; status: string; targetCount: number; message: string | null; declineReason: string | null; createdAt: string; consultant: string; requestedBy: string; job: string; jobId: string; company: string; city: string; submitted: number };

const TONE = { pending: "warning", accepted: "info", in_progress: "brand", completed: "success", declined: "danger", cancelled: "neutral" } as const;
const LABEL = { pending: "Waiting for answer", accepted: "Accepted", in_progress: "In progress", completed: "Completed", declined: "Declined", cancelled: "Cancelled" } as Record<string, string>;

async function call(path: string, body: unknown, success: string, router: ReturnType<typeof useRouter>) {
  try {
    await api(path, { method: path.endsWith("submissions") ? "POST" : "PATCH", body });
    toast.success(success);
    router.refresh();
    return true;
  } catch (e) {
    toast.error(e instanceof ApiClientError ? e.message : "Something went wrong");
    return false;
  }
}

export function RequestList({ rows, isConsultant }: { rows: Row[]; isConsultant: boolean }) {
  const router = useRouter();
  const [declining, setDeclining] = useState<Row | null>(null);
  const [submitting, setSubmitting] = useState<Row | null>(null);
  return (
    <div className="space-y-3">
      {rows.map((r) => (
        <Card key={r.id} className="p-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="font-medium">{r.job} <span className="font-normal text-fg-muted">· {r.company} · {r.city}</span></p>
              <p className="mt-0.5 text-[13px] text-fg-muted">
                {isConsultant ? `From ${r.requestedBy}` : `To ${r.consultant}`} · {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {r.submitted} of {r.targetCount} candidates submitted
              </p>
              {r.message && <p className="mt-1 text-[13px]">{r.message}</p>}
              {r.declineReason && <p className="mt-1 text-[13px] text-danger-700">Declined: {r.declineReason}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={TONE[r.status as keyof typeof TONE] ?? "neutral"}>{LABEL[r.status] ?? r.status}</Badge>
              {isConsultant && r.status === "pending" && (
                <>
                  <Button size="sm" onClick={() => call(`/api/sourcing/${r.id}`, { action: "accept" }, "Request accepted", router)}>Accept</Button>
                  <Button size="sm" variant="secondary" onClick={() => setDeclining(r)}>Decline</Button>
                </>
              )}
              {isConsultant && (r.status === "accepted" || r.status === "in_progress") && (
                <>
                  <Button size="sm" onClick={() => setSubmitting(r)}>Submit a candidate</Button>
                  <Button size="sm" variant="ghost" onClick={() => call(`/api/sourcing/${r.id}`, { action: "complete" }, "Request marked complete", router)}>Mark complete</Button>
                </>
              )}
              {!isConsultant && ["pending", "accepted", "in_progress"].includes(r.status) && (
                <>
                  {r.submitted > 0 && <Button size="sm" variant="secondary" asChild><Link href={`/app/employer/pipeline?job=${r.jobId}`}>View pipeline</Link></Button>}
                  <Button size="sm" variant="ghost" onClick={() => call(`/api/sourcing/${r.id}`, { action: "cancel" }, "Request cancelled", router)}>Cancel request</Button>
                </>
              )}
            </div>
          </div>
        </Card>
      ))}
      {declining && <DeclineDialog row={declining} onClose={() => setDeclining(null)} />}
      {submitting && <SubmitDialog row={submitting} onClose={() => setSubmitting(null)} />}
    </div>
  );
}

function DeclineDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const router = useRouter();
  const [reason, setReason] = useState("");
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Decline the request for ${row.job}?`} description="The company sees your reason.">
        <form onSubmit={async (e) => { e.preventDefault(); if (await call(`/api/sourcing/${row.id}`, { action: "decline", reason }, "Request declined", router)) onClose(); }} className="space-y-3">
          <Field label="Reason" htmlFor="dec-r"><Textarea id="dec-r" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" variant="danger">Decline</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function SubmitDialog({ row, onClose }: { row: Row; onClose: () => void }) {
  const router = useRouter();
  const [picked, setPicked] = useState<Pick[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!picked[0]) return;
    setBusy(true);
    if (await call(`/api/sourcing/${row.id}/submissions`, { candidateProfileId: picked[0].id, note }, `${picked[0].name} submitted; they were told`, router)) onClose();
    setBusy(false);
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Submit a candidate for ${row.job}`} description="The candidate is told that you put them forward, and can withdraw.">
        <form onSubmit={submit} className="space-y-3">
          <CandidatePicker multiple={false} selected={picked} onChange={setPicked} />
          <Field label="Note for the company (optional)" htmlFor="sub-n"><Textarea id="sub-n" rows={2} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={!picked[0] || busy}>{busy ? "Submitting…" : "Submit"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function NewRequestButton({ jobs, consultants }: { jobs: { id: string; title: string }[]; consultants: { id: string; fullName: string; consultancy: string | null }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ jobId: jobs[0]?.id ?? "", consultantId: consultants[0]?.id ?? "", targetCount: "5", message: "" });
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api("/api/sourcing", { method: "POST", body: { ...f, targetCount: Number(f.targetCount) } });
      toast.success("Request sent");
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not send the request");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><Plus />New request</Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent title="Ask a consultant to source candidates" description="Only jobs that are published and open to consultants can be chosen.">
            {jobs.length === 0 ? (
              <p className="text-sm text-fg-muted">You have no published job open to consultants. Open one to consultants from its edit page first.</p>
            ) : (
              <form onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
                <Field label="Job" htmlFor="nr-job" className="sm:col-span-2"><Select id="nr-job" value={f.jobId} onChange={(e) => setF({ ...f, jobId: e.target.value })}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</Select></Field>
                <Field label="Consultant" htmlFor="nr-con"><Select id="nr-con" value={f.consultantId} onChange={(e) => setF({ ...f, consultantId: e.target.value })}>{consultants.map((c) => <option key={c.id} value={c.id}>{c.fullName}{c.consultancy ? ` (${c.consultancy})` : ""}</option>)}</Select></Field>
                <Field label="Candidates wanted" htmlFor="nr-n"><Input id="nr-n" type="number" min={1} max={50} value={f.targetCount} onChange={(e) => setF({ ...f, targetCount: e.target.value })} /></Field>
                <Field label="Message (optional)" htmlFor="nr-m" className="sm:col-span-2"><Textarea id="nr-m" rows={3} maxLength={2000} value={f.message} onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
                <div className="flex justify-end gap-2 sm:col-span-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={busy || !f.consultantId}>{busy ? "Sending…" : "Send request"}</Button></div>
              </form>
            )}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
