"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

type Target = { id: string; label: string; hint: string };

export function NewRestriction() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [type, setType] = useState<"user" | "organisation">("user");
  const [q, setQ] = useState("");
  const [options, setOptions] = useState<Target[]>([]);
  const [chosen, setChosen] = useState<Target | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);

  const searching = open && !chosen && q.trim().length >= 2;
  useEffect(() => {
    if (!searching) return;
    const t = setTimeout(() => {
      api<Target[]>(`/api/admin/restrictions/targets?type=${type}&q=${encodeURIComponent(q.trim())}`).then(setOptions).catch(() => setOptions([]));
    }, 250);
    return () => clearTimeout(t);
  }, [q, type, searching]);
  const shown = searching ? options : [];

  function reset() { setQ(""); setChosen(null); setReason(""); setOptions([]); }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!chosen) return;
    setBusy(true);
    try {
      await api("/api/admin/restrictions", { method: "POST", body: { target: type, id: chosen.id, reason } });
      toast.success(`${chosen.label} restricted`);
      setOpen(false); reset();
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not restrict");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
      <Button onClick={() => setOpen(true)}>New restriction</Button>
      <DialogContent title="New restriction" description={type === "user" ? "The account is suspended and signed out everywhere." : "The organisation's jobs leave the job board. Its members are told."}>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Restrict" htmlFor="rs-type"><Select id="rs-type" value={type} onChange={(e) => { setType(e.target.value as "user" | "organisation"); reset(); }}><option value="user">A person&apos;s account</option><option value="organisation">An organisation</option></Select></Field>
          {chosen ? (
            <div className="flex items-center justify-between rounded-md bg-ink-50 px-3 py-2 text-[13px]"><span><b>{chosen.label}</b> <span className="text-fg-muted">{chosen.hint}</span></span><Button type="button" size="sm" variant="ghost" onClick={() => setChosen(null)}>Change</Button></div>
          ) : (
            <Field label={type === "user" ? "Name or email" : "Organisation name"} htmlFor="rs-q">
              <Input id="rs-q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type at least 2 letters" autoComplete="off" />
              {shown.length > 0 && (
                <ul className="mt-1 max-h-48 overflow-auto rounded-md ring-1 ring-line" role="listbox">
                  {shown.map((o) => <li key={o.id}><button type="button" className="w-full px-3 py-1.5 text-left text-[13px] hover:bg-ink-50" onClick={() => setChosen(o)}>{o.label} <span className="text-fg-muted">{o.hint}</span></button></li>)}
                </ul>
              )}
            </Field>
          )}
          <Field label="Reason" htmlFor="rs-reason"><Textarea id="rs-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button type="submit" variant="danger" disabled={busy || !chosen || reason.trim().length < 5}>{busy ? "Restricting…" : "Restrict"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function LiftRestriction({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function lift() {
    setBusy(true);
    try {
      await api(`/api/admin/restrictions/${id}/lift`, { method: "POST", body: { note } });
      toast.success(`Restriction on ${name} lifted`);
      setOpen(false); setNote("");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not lift");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Lift</Button>
      <DialogContent title={`Lift the restriction on ${name}?`} description="Access is restored at once. This is recorded in the audit trail." footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={note.trim().length < 5} onClick={lift}>Lift restriction</Button></>}>
        <Field label="Reason" htmlFor={`lift-${id}`}><Textarea id={`lift-${id}`} rows={2} maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </DialogContent>
    </Dialog>
  );
}
