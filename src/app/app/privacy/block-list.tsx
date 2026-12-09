"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Ban, Building2, Search, UserRound } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form-controls";
import { Card, CardBody, CardHeader, EmptyState } from "@/components/ui/surface";
import { ConfirmDialog } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

type Hit = { kind: "organisation" | "user"; id: string; label: string; detail: string };
type Block = { id: string; label: string; kind: string; createdAt: string };

export function BlockList({ blocks }: { blocks: Block[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[]>([]);
  const [searching, setSearching] = useState(false);
  const [target, setTarget] = useState<Hit | null>(null);
  const [unblock, setUnblock] = useState<Block | null>(null);
  const [busy, setBusy] = useState(false);
  const shown = q.trim().length >= 2 ? hits : []; // never show results for a cleared search

  useEffect(() => {
    const term = q.trim();
    if (term.length < 2) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(`/api/me/blocks?q=${encodeURIComponent(term)}`, { signal: ctrl.signal });
        const json = await res.json();
        if (res.ok) setHits([...json.data.organisations, ...json.data.people]);
      } catch { /* aborted */ } finally { setSearching(false); }
    }, 300);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [q]);

  async function doBlock() {
    if (!target) return;
    setBusy(true);
    try {
      await api("/api/me/blocks", { method: "POST", body: target.kind === "user" ? { userId: target.id } : { organisationId: target.id } });
      toast.success(`${target.label} can no longer see your profile`);
      setTarget(null); setQ(""); setHits([]);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not block");
    } finally { setBusy(false); }
  }

  async function doUnblock() {
    if (!unblock) return;
    setBusy(true);
    try {
      await api(`/api/me/blocks/${unblock.id}`, { method: "DELETE" });
      toast.success(`Unblocked ${unblock.label}`);
      setUnblock(null);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not unblock");
    } finally { setBusy(false); }
  }

  return (
    <Card>
      <CardHeader title="Blocked companies & people" description="Blocked parties can't find you, view your profile or see your applications." />
      <CardBody className="border-b border-line">
        <label htmlFor="block-search" className="sr-only">Search a company or person to block</label>
        <div className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
          <Input id="block-search" className="pl-8" placeholder="Search a company, recruiter or consultant…" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {q.trim().length >= 2 && (
          <ul className="mt-2 divide-y divide-line rounded-md border border-line">
            {searching && shown.length === 0 && <li className="px-3 py-2.5 text-[13px] text-fg-muted">Searching…</li>}
            {!searching && shown.length === 0 && <li className="px-3 py-2.5 text-[13px] text-fg-muted">No matches</li>}
            {shown.map((h) => (
              <li key={`${h.kind}-${h.id}`} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="flex min-w-0 items-center gap-2 text-[13px]">
                  {h.kind === "organisation" ? <Building2 className="size-4 text-ink-400" /> : <UserRound className="size-4 text-ink-400" />}
                  <span className="truncate font-medium">{h.label}</span>
                  <span className="truncate text-fg-muted">{h.detail}</span>
                </span>
                <Button size="sm" variant="secondary" onClick={() => setTarget(h)}>Block</Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
      {blocks.length === 0 ? (
        <EmptyState icon={<Ban />} title="You haven't blocked anyone" />
      ) : (
        <ul className="divide-y divide-line">
          {blocks.map((b) => (
            <li key={b.id} className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <p className="text-sm font-medium">{b.label}</p>
                <p className="text-xs capitalize text-fg-muted">{b.kind} · blocked {format(new Date(b.createdAt), "d MMM yyyy")}</p>
              </div>
              <Button variant="ghost" size="sm" onClick={() => setUnblock(b)}>Unblock</Button>
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog open={!!target} onOpenChange={(o) => !o && setTarget(null)} title={`Block ${target?.label}?`} description={target?.kind === "organisation" ? "Everyone at this company will lose access to your profile, including recruiters." : "This person will no longer be able to find or view your profile."} confirmLabel="Block" tone="danger" loading={busy} onConfirm={doBlock} />
      <ConfirmDialog open={!!unblock} onOpenChange={(o) => !o && setUnblock(null)} title={`Unblock ${unblock?.label}?`} description="They'll be able to see your profile again according to your visibility settings." confirmLabel="Unblock" loading={busy} onConfirm={doUnblock} />
    </Card>
  );
}
