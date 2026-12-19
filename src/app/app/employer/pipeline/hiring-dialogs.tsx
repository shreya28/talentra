"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

/** Local date-time for <input type="datetime-local">, defaulting to tomorrow 11:00. */
function defaultSlot() {
  const d = new Date(Date.now() + 86_400_000);
  d.setHours(11, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T11:00`;
}

export function ScheduleInterviewDialog({ applicationId, name, onClose, onDone }: { applicationId: string; name: string; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [people, setPeople] = useState<{ id: string; fullName: string }[]>([]);
  const [f, setF] = useState({ title: "Technical interview", mode: "video", scheduledAt: defaultSlot(), durationMinutes: "45", locationOrLink: "", interviewerId: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ id: string; fullName: string }[]>(`/api/applications/${applicationId}/interviewers`).then(setPeople).catch(() => setPeople([]));
  }, [applicationId]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/api/applications/${applicationId}/interviews`, {
        method: "POST",
        body: { title: f.title, mode: f.mode, scheduledAt: new Date(f.scheduledAt).toISOString(), durationMinutes: Number(f.durationMinutes), locationOrLink: f.locationOrLink, interviewerId: f.interviewerId || undefined },
      });
      toast.success(`Interview scheduled with ${name}`);
      onDone();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) { setErrors(err.fieldErrors); toast.error(err.message); } else toast.error("Could not schedule the interview");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Schedule an interview with ${name}`} description="The candidate is notified in the app. A shortlisted candidate moves to Interview.">
        <form id="iv-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Title" htmlFor="iv-title" error={errors.title} className="sm:col-span-2"><Input id="iv-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required minLength={2} maxLength={150} /></Field>
          <Field label="Date and time" htmlFor="iv-at" error={errors.scheduledAt}><Input id="iv-at" type="datetime-local" value={f.scheduledAt} onChange={(e) => setF({ ...f, scheduledAt: e.target.value })} required /></Field>
          <Field label="Length (minutes)" htmlFor="iv-dur" error={errors.durationMinutes}><Input id="iv-dur" type="number" min={15} max={480} step={15} value={f.durationMinutes} onChange={(e) => setF({ ...f, durationMinutes: e.target.value })} required /></Field>
          <Field label="Format" htmlFor="iv-mode">
            <Select id="iv-mode" value={f.mode} onChange={(e) => setF({ ...f, mode: e.target.value })}>
              <option value="video">Video call</option><option value="phone">Phone</option><option value="in_person">In person</option>
            </Select>
          </Field>
          <Field label="Interviewer" htmlFor="iv-who" error={errors.interviewerId}>
            <Select id="iv-who" value={f.interviewerId} onChange={(e) => setF({ ...f, interviewerId: e.target.value })}>
              <option value="">Me</option>
              {people.map((p) => <option key={p.id} value={p.id}>{p.fullName}</option>)}
            </Select>
          </Field>
          <Field label={f.mode === "in_person" ? "Address" : "Meeting link or number"} htmlFor="iv-loc" error={errors.locationOrLink} required={f.mode === "in_person"} className="sm:col-span-2">
            <Input id="iv-loc" value={f.locationOrLink} onChange={(e) => setF({ ...f, locationOrLink: e.target.value })} maxLength={500} required={f.mode === "in_person"} />
          </Field>
        </form>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="iv-form" disabled={busy}>{busy ? "Scheduling…" : "Schedule"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function MakeOfferDialog({ applicationId, name, jobTitle, onClose, onDone }: { applicationId: string; name: string; jobTitle: string; onClose: () => void; onDone: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({ title: jobTitle, salary: "", joiningDate: "", expiresInDays: "7" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/api/applications/${applicationId}/offers`, { method: "POST", body: { title: f.title, salary: f.salary, joiningDate: f.joiningDate || undefined, expiresInDays: Number(f.expiresInDays) } });
      toast.success(`Offer sent to ${name}`);
      onDone();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) { setErrors(err.fieldErrors); toast.error(err.message); } else toast.error("Could not send the offer");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Make an offer to ${name}`} description="The candidate sees the offer in the app and can accept or decline it until it expires.">
        <form id="of-form" onSubmit={submit} className="grid gap-3 sm:grid-cols-2">
          <Field label="Position" htmlFor="of-title" error={errors.title} className="sm:col-span-2"><Input id="of-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} required minLength={2} maxLength={200} /></Field>
          <Field label="Annual salary (₹)" htmlFor="of-sal" error={errors.salary} hint="For example 8,50,000"><Input id="of-sal" inputMode="decimal" value={f.salary} onChange={(e) => setF({ ...f, salary: e.target.value })} required /></Field>
          <Field label="Joining date" htmlFor="of-join" error={errors.joiningDate}><Input id="of-join" type="date" value={f.joiningDate} onChange={(e) => setF({ ...f, joiningDate: e.target.value })} /></Field>
          <Field label="Respond within" htmlFor="of-exp" error={errors.expiresInDays}>
            <Select id="of-exp" value={f.expiresInDays} onChange={(e) => setF({ ...f, expiresInDays: e.target.value })}>
              {[3, 7, 14, 30].map((d) => <option key={d} value={d}>{d} days</option>)}
            </Select>
          </Field>
        </form>
        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
          <Button type="submit" form="of-form" disabled={busy}>{busy ? "Sending…" : "Send offer"}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
