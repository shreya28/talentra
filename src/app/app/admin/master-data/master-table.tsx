"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Badge, Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

type Row = { id: string; name: string; extra: string | null; isActive: boolean };
type Props = { kind: string; label: string; extraLabel: string | null; rows: Row[]; states: { id: string; name: string }[]; capped: boolean };

export function MasterTable({ kind, label, extraLabel, rows, states, capped }: Props) {
  const router = useRouter();
  const [adding, setAdding] = useState(false);
  const [renaming, setRenaming] = useState<Row | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  async function toggle(r: Row) {
    setBusy(r.id);
    try {
      await api(`/api/admin/master-data/${kind}/${r.id}`, { method: "PATCH", body: { isActive: !r.isActive } });
      toast.success(r.isActive ? `${r.name} switched off` : `${r.name} switched on`);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <div className="mb-2 flex items-center justify-between">
        <p className="text-[13px] text-fg-muted">{rows.length}{capped ? "+" : ""} shown{capped && " (search to narrow)"}</p>
        <Button size="sm" onClick={() => setAdding(true)}>Add</Button>
      </div>
      <Card>
        {rows.length === 0 ? <EmptyState title="Nothing found" description="Try another search, or add an entry." /> : (
          <Table>
            <THead><tr><TH>Name</TH>{extraLabel && <TH>{extraLabel}</TH>}<TH>Status</TH><TH /></tr></THead>
            <tbody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className={r.isActive ? "font-medium" : "text-fg-muted"}>{r.name}</TD>
                  {extraLabel && <TD className="text-fg-muted">{r.extra ?? "—"}</TD>}
                  <TD>{r.isActive ? <Badge tone="success">In use</Badge> : <Badge>Switched off</Badge>}</TD>
                  <TD className="text-right whitespace-nowrap">
                    <Button size="sm" variant="ghost" onClick={() => setRenaming(r)}>Rename</Button>
                    <Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => toggle(r)}>{r.isActive ? "Switch off" : "Switch on"}</Button>
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
      </Card>
      {adding && <EntryDialog kind={kind} title={`Add to ${label.toLowerCase()}`} extraLabel={extraLabel} states={states} onClose={() => setAdding(false)} />}
      {renaming && <EntryDialog kind={kind} title={`Rename ${renaming.name}`} row={renaming} extraLabel={null} states={[]} onClose={() => setRenaming(null)} />}
    </>
  );
}

function EntryDialog({ kind, title, row, extraLabel, states, onClose }: { kind: string; title: string; row?: Row; extraLabel: string | null; states: { id: string; name: string }[]; onClose: () => void }) {
  const router = useRouter();
  const [name, setName] = useState(row?.name ?? "");
  const [extra, setExtra] = useState("");
  const [stateId, setStateId] = useState(states[0]?.id ?? "");
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      if (row) await api(`/api/admin/master-data/${kind}/${row.id}`, { method: "PATCH", body: { name } });
      else await api(`/api/admin/master-data/${kind}`, { method: "POST", body: { name, extra: extra || undefined, stateId: kind === "city" ? stateId : undefined } });
      toast.success(row ? "Renamed" : `${name} added`);
      onClose();
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) { setError(err.fieldErrors?.name ?? err.message); } else toast.error("Could not save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={title} description={row ? "The new name shows everywhere the entry is used." : undefined}>
        <form onSubmit={submit} className="space-y-3">
          <Field label="Name" htmlFor="md-name" error={error}><Input id="md-name" value={name} onChange={(e) => { setName(e.target.value); setError(undefined); }} maxLength={150} required autoFocus /></Field>
          {extraLabel && kind === "city" && <Field label="State" htmlFor="md-state"><Select id="md-state" value={stateId} onChange={(e) => setStateId(e.target.value)}>{states.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>}
          {extraLabel && kind !== "city" && <Field label={`${extraLabel} (optional)`} htmlFor="md-extra"><Input id="md-extra" type={kind === "qualification" ? "number" : "text"} min={0} max={100} value={extra} onChange={(e) => setExtra(e.target.value)} maxLength={80} /></Field>}
          <div className="flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onClose}>Cancel</Button><Button type="submit" disabled={busy || name.trim().length < 2}>{busy ? "Saving…" : "Save"}</Button></div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
