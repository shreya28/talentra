"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { MapPin, MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Avatar, Badge } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Menu, MenuContent, MenuItem, MenuLabel, MenuSeparator, MenuTrigger } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { PIPELINE_COLUMNS, STATUS_LABEL, TRANSITIONS } from "@/lib/applications/status";
import { cn, experienceLabel } from "@/lib/utils";
import { MatchExplanation } from "./match-panels";
import { MakeOfferDialog, ScheduleInterviewDialog } from "./hiring-dialogs";
import type { ApplicationStatus } from "@/generated/prisma/enums";

type Card = { id: string; profileId?: string; status: ApplicationStatus; appliedAt: string; source: string; name: string; headline: string | null; city: string | null; experienceMonths: number; match: number | null };

const CLOSED: ApplicationStatus[] = ["rejected", "withdrawn", "cancelled", "offer_declined"];

export function PipelineBoard({ initial, canManage, canInterview = false, canOffer = false, jobTitle = "" }: { initial: Card[]; canManage: boolean; canInterview?: boolean; canOffer?: boolean; jobTitle?: string }) {
  const [cards, setCards] = useState(initial);
  const [dialog, setDialog] = useState<{ kind: "interview" | "offer"; card: Card } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<ApplicationStatus | null>(null);
  const [showClosed, setShowClosed] = useState(false);
  const [byMatch, setByMatch] = useState(false);

  const byStatus = useMemo(() => {
    const m = new Map<ApplicationStatus, Card[]>();
    const ordered = byMatch ? [...cards].sort((a, b) => (b.match ?? -1) - (a.match ?? -1)) : cards;
    for (const c of ordered) m.set(c.status, [...(m.get(c.status) ?? []), c]);
    return m;
  }, [cards, byMatch]);
  const closedCount = CLOSED.reduce((n, s) => n + (byStatus.get(s)?.length ?? 0), 0);

  // Non-managers (consultants) may only shortlist.
  const allowed = (from: ApplicationStatus) => TRANSITIONS[from].filter((t) => t !== "withdrawn" && t !== "offer_declined" && (canManage || t === "shortlisted"));

  async function move(id: string, to: ApplicationStatus) {
    const card = cards.find((c) => c.id === id);
    if (!card || card.status === to) return;
    if (!allowed(card.status).includes(to)) {
      toast.error(`Can't move from ${STATUS_LABEL[card.status]} to ${STATUS_LABEL[to]}`);
      return;
    }
    const prev = cards;
    setCards((cs) => cs.map((c) => (c.id === id ? { ...c, status: to } : c))); // optimistic
    try {
      await api(`/api/applications/${id}/status`, { method: "PATCH", body: { status: to } });
      toast.success(`${card.name} → ${STATUS_LABEL[to]}`);
    } catch (e) {
      setCards(prev); // roll back
      toast.error(e instanceof ApiClientError ? e.message : "Could not move candidate");
    }
  }

  const columns: ApplicationStatus[] = showClosed ? [...PIPELINE_COLUMNS, "rejected"] : PIPELINE_COLUMNS;

  const done = (id: string, status: ApplicationStatus) => { setCards((cs) => cs.map((c) => (c.id === id ? { ...c, status } : c))); setDialog(null); };

  return (
    <div>
      {dialog?.kind === "interview" && <ScheduleInterviewDialog applicationId={dialog.card.id} name={dialog.card.name} onClose={() => setDialog(null)} onDone={() => done(dialog.card.id, "interview")} />}
      {dialog?.kind === "offer" && <MakeOfferDialog applicationId={dialog.card.id} name={dialog.card.name} jobTitle={jobTitle} onClose={() => setDialog(null)} onDone={() => done(dialog.card.id, "offered")} />}
      <div className="mb-3 flex items-center justify-between text-[13px]">
        <p className="text-fg-muted"><span className="font-medium text-fg tabular">{cards.length}</span> applicants</p>
        <div className="flex items-center gap-1">
        <Button variant="ghost" size="sm" onClick={() => setByMatch((v) => !v)} aria-pressed={byMatch}>
          {byMatch ? "Most recent first" : "Sort by match"}
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setShowClosed((v) => !v)} aria-pressed={showClosed}>
          {showClosed ? "Hide" : "Show"} rejected ({closedCount})
        </Button>
        </div>
      </div>
      <div className="flex gap-3 overflow-x-auto pb-4">
        {columns.map((col) => {
          const list = col === "rejected" ? CLOSED.flatMap((s) => byStatus.get(s) ?? []) : (byStatus.get(col) ?? []);
          const dragCard = dragId ? cards.find((c) => c.id === dragId) : null;
          const droppable = !!dragCard && allowed(dragCard.status).includes(col);
          return (
            <section
              key={col}
              aria-label={`${STATUS_LABEL[col]} column`}
              onDragOver={(e) => { if (droppable) { e.preventDefault(); setOverCol(col); } }}
              onDragLeave={() => setOverCol((c) => (c === col ? null : c))}
              onDrop={(e) => { e.preventDefault(); setOverCol(null); if (dragId) move(dragId, col); setDragId(null); }}
              className={cn(
                "flex w-72 shrink-0 flex-col rounded-lg border bg-ink-50/80 transition-colors",
                overCol === col ? "border-brand-400 bg-brand-50/50" : droppable ? "border-dashed border-brand-300" : "border-line",
              )}
            >
              <header className="flex items-center justify-between px-3 py-2.5">
                <h2 className="text-[13px] font-semibold">{col === "rejected" ? "Closed" : STATUS_LABEL[col]}</h2>
                <span className="rounded-xs bg-surface px-1.5 text-2xs font-medium text-fg-muted ring-1 ring-line tabular">{list.length}</span>
              </header>
              <ol className="flex min-h-24 flex-1 flex-col gap-2 px-2 pb-2">
                {list.length === 0 && <li className="rounded-md border border-dashed border-line-strong px-3 py-6 text-center text-xs text-fg-subtle">No candidates</li>}
                {list.map((c) => {
                  const next = allowed(c.status);
                  const canSchedule = canInterview && (c.status === "shortlisted" || c.status === "interview");
                  const canMakeOffer = canOffer && c.status === "interview";
                  return (
                    <li
                      key={c.id}
                      draggable={next.length > 0}
                      onDragStart={() => setDragId(c.id)}
                      onDragEnd={() => { setDragId(null); setOverCol(null); }}
                      className={cn("group rounded-md border border-line bg-surface p-3 shadow-xs transition-shadow hover:shadow-sm", next.length > 0 && "cursor-grab active:cursor-grabbing", dragId === c.id && "opacity-50")}
                    >
                      <div className="flex items-start gap-2.5">
                        <Avatar name={c.name} className="size-7" />
                        <div className="min-w-0 flex-1">
                          {c.profileId ? <Link href={`/app/candidates/${c.profileId}?from=application`} draggable={false} className="block truncate text-[13px] font-medium hover:text-brand-700">{c.name}</Link> : <p className="truncate text-[13px] font-medium">{c.name}</p>}
                          <p className="truncate text-xs text-fg-muted">{c.headline ?? "—"}</p>
                        </div>
                        {(next.length > 0 || canSchedule || canMakeOffer) && (
                          <Menu>
                            <MenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" className="-mr-1 -mt-1 size-7 opacity-60 group-hover:opacity-100" aria-label={`Move ${c.name}`}><MoreHorizontal /></Button>
                            </MenuTrigger>
                            <MenuContent>
                              {canSchedule && <MenuItem onSelect={() => setDialog({ kind: "interview", card: c })}>Schedule interview…</MenuItem>}
                              {canMakeOffer && <MenuItem onSelect={() => setDialog({ kind: "offer", card: c })}>Make offer…</MenuItem>}
                              {(canSchedule || canMakeOffer) && <MenuSeparator />}
                              <MenuLabel>Move to</MenuLabel>
                              {next.filter((t) => t !== "rejected" && t !== "cancelled").map((t) => <MenuItem key={t} onSelect={() => move(c.id, t)}>{STATUS_LABEL[t]}</MenuItem>)}
                              {next.some((t) => t === "rejected" || t === "cancelled") && <MenuSeparator />}
                              {next.includes("rejected") && <MenuItem destructive onSelect={() => move(c.id, "rejected")}>Reject</MenuItem>}
                            </MenuContent>
                          </Menu>
                        )}
                      </div>
                      <div className="mt-2.5 flex items-center justify-between text-2xs text-fg-subtle">
                        <span className="flex items-center gap-1"><MapPin className="size-3" />{c.city ?? "—"} · {experienceLabel(c.experienceMonths)}</span>
                        <span>{formatDistanceToNow(new Date(c.appliedAt), { addSuffix: true })}</span>
                      </div>
                      <div className="mt-2 flex flex-wrap gap-1" onDragStart={(e) => e.stopPropagation()}>
                        <MatchExplanation applicationId={c.id} name={c.name} score={c.match} />
                      {(c.source !== "direct" || CLOSED.includes(c.status)) && (
                        <>
                          {c.source !== "direct" && <Badge tone="brand" className="capitalize">{c.source.replace("_", " ")}</Badge>}
                          {CLOSED.includes(c.status) && <Badge tone="danger">{STATUS_LABEL[c.status]}</Badge>}
                        </>
                      )}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}
