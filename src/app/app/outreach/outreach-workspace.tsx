"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { CandidatePicker, type Pick } from "../sourcing/candidate-picker";

export function NewOutreachButton({ jobs }: { jobs: { id: string; title: string }[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ subject: "", body: "", jobId: "" });
  const [picked, setPicked] = useState<Pick[]>([]);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ sent: number; skipped: number }>("/api/outreach", { method: "POST", body: { ...f, jobId: f.jobId || undefined, candidateProfileIds: picked.map((p) => p.id) } });
      toast.success(`Sent to ${r.sent} candidate${r.sent === 1 ? "" : "s"}${r.skipped ? `; ${r.skipped} skipped` : ""}`);
      setOpen(false);
      setPicked([]);
      setF({ subject: "", body: "", jobId: "" });
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not send");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button size="sm" onClick={() => setOpen(true)}><Plus />New message</Button>
      {open && (
        <Dialog open onOpenChange={setOpen}>
          <DialogContent title="Message candidates" description="Delivered to their Talentra notifications. Nothing is charged for now." className="max-w-xl">
            <form onSubmit={submit} className="space-y-3">
              <Field label="About a job (optional)" htmlFor="ou-job"><Select id="ou-job" value={f.jobId} onChange={(e) => setF({ ...f, jobId: e.target.value })}><option value="">No job</option>{jobs.map((j) => <option key={j.id} value={j.id}>{j.title}</option>)}</Select></Field>
              <Field label="Subject" htmlFor="ou-s"><Input id="ou-s" value={f.subject} onChange={(e) => setF({ ...f, subject: e.target.value })} required minLength={3} maxLength={200} /></Field>
              <Field label="Message" htmlFor="ou-b"><Textarea id="ou-b" rows={4} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} required minLength={10} maxLength={4000} /></Field>
              <Field label="Recipients" htmlFor="ou-pick"><CandidatePicker multiple selected={picked} onChange={setPicked} /></Field>
              <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" disabled={busy || picked.length === 0}>{busy ? "Sending…" : `Send to ${picked.length}`}</Button></div>
            </form>
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}

export function SendQueued({ id }: { id: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button size="sm" variant="secondary" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        const r = await api<{ sent: number; skipped: number }>(`/api/outreach/${id}/send`, { method: "POST" });
        toast.success(`Sent to ${r.sent}${r.skipped ? `; ${r.skipped} no longer accept contact` : ""}`);
        router.refresh();
      } catch (e) {
        toast.error(e instanceof ApiClientError ? e.message : "Could not send");
      } finally {
        setBusy(false);
      }
    }}>Send</Button>
  );
}
