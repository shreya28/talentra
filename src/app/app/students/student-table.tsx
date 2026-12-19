"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge, Card, Progress } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

type Row = { id: string; name: string; enrolmentNumber: string | null; graduationYear: number | null; completionScore: number; headline: string | null; applications: number; placed: boolean; active: number };

export function StudentTable({ rows, jobs }: { rows: Row[]; jobs: { id: string; title: string }[] }) {
  const router = useRouter();
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [recommending, setRecommending] = useState(false);
  const [unlinking, setUnlinking] = useState<Row | null>(null);
  const [busy, setBusy] = useState(false);
  const all = chosen.size === rows.length && rows.length > 0;
  const toggle = (id: string) => setChosen((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  async function unlink() {
    if (!unlinking) return;
    setBusy(true);
    try {
      await api(`/api/students/${unlinking.id}`, { method: "DELETE" });
      toast.success(`${unlinking.name} removed; they were told`);
      setUnlinking(null);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not remove the student");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="mb-2 flex items-center justify-between text-[13px]">
        <p className="text-fg-muted">{rows.length} shown{chosen.size > 0 && `, ${chosen.size} chosen`}</p>
        <Button size="sm" disabled={chosen.size === 0} onClick={() => setRecommending(true)}>Recommend a job</Button>
      </div>
      <Card>
        <Table>
          <THead>
            <tr>
              <TH className="w-0"><input type="checkbox" aria-label="Choose all students" checked={all} onChange={() => setChosen(all ? new Set() : new Set(rows.map((r) => r.id)))} className="accent-brand-600" /></TH>
              <TH>Student</TH><TH>Enrolment</TH><TH>Graduating</TH><TH>Profile</TH><TH className="text-right">Applications</TH><TH>Status</TH><TH />
            </tr>
          </THead>
          <tbody>
            {rows.map((r) => (
              <TR key={r.id}>
                <TD><input type="checkbox" aria-label={`Choose ${r.name}`} checked={chosen.has(r.id)} onChange={() => toggle(r.id)} className="accent-brand-600" /></TD>
                <TD><Link href={`/app/candidates/${r.id}`} className="font-medium hover:text-brand-700">{r.name}</Link><span className="block max-w-64 truncate text-xs text-fg-muted">{r.headline ?? "—"}</span></TD>
                <TD className="font-mono text-xs">{r.enrolmentNumber ?? "—"}</TD>
                <TD>{r.graduationYear ?? "—"}</TD>
                <TD className="w-32"><Progress value={r.completionScore} label={`${r.completionScore}%`} /></TD>
                <TD className="text-right tabular">{r.applications}</TD>
                <TD>{r.placed ? <Badge tone="success">Placed</Badge> : r.active ? <Badge tone="info">Applying ({r.active})</Badge> : <Badge>Not applying</Badge>}</TD>
                <TD className="text-right"><Button size="sm" variant="ghost" onClick={() => setUnlinking(r)}>Remove</Button></TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>
      {recommending && <RecommendDialog jobs={jobs} studentIds={[...chosen]} onClose={() => setRecommending(false)} onDone={() => { setRecommending(false); setChosen(new Set()); }} />}
      <ConfirmDialog open={!!unlinking} onOpenChange={(o) => !o && setUnlinking(null)} title={`Remove ${unlinking?.name ?? "this student"}?`} description="Use this only for someone who is not your student. They are told, and their profile is no longer shared with your placement cell." confirmLabel="Remove" tone="danger" loading={busy} onConfirm={unlink} />
    </>
  );
}

function RecommendDialog({ jobs, studentIds, onClose, onDone }: { jobs: { id: string; title: string }[]; studentIds: string[]; onClose: () => void; onDone: () => void }) {
  const [jobId, setJobId] = useState(jobs[0]?.id ?? "");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ sent: number }>("/api/students/recommend", { method: "POST", body: { jobId, studentIds, note } });
      toast.success(`Recommended to ${r.sent} student${r.sent === 1 ? "" : "s"}`);
      onDone();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Recommend a job to ${studentIds.length} student${studentIds.length === 1 ? "" : "s"}`} description="They get a notification linking to the job.">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Job" htmlFor="rc-job"><Select id="rc-job" value={jobId} onChange={(e) => setJobId(e.target.value)}>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</Select></Field>
          <Field label="Note (optional)" htmlFor="rc-note"><Textarea id="rc-note" rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || !jobId}>{busy ? "Sending…" : "Recommend"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
