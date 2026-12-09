"use client";

import { useState } from "react";
import { Sparkles } from "lucide-react";
import { Badge, Progress, Skeleton } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Dialog, DialogTrigger, DrawerContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { cn, experienceLabel } from "@/lib/utils";

type Part = {
  key: "skills" | "semantic" | "experience" | "qualification" | "location";
  label: string;
  status: "scored" | "not_applicable" | "no_data";
  score: number | null;
  summary: string;
  effectiveWeight: number;
  evidence?: Array<Record<string, unknown>>;
};
type Explained = { status: "scored"; score: number; components: Part[]; computedAt: string; current: boolean; note: string } | { status: "pending"; message: string };
type Suggestion = { candidateProfileId: string; headline: string | null; experienceMonths: number; city: string | null; score: number; components: Part[] };

const ADVISORY = "Advisory only. Scores support your judgement; they never move or reject a candidate.";

export function MatchBadge({ score, className }: { score: number | null; className?: string }) {
  if (score == null) return <Badge className={className}>Scoring…</Badge>;
  return <Badge tone={score >= 60 ? "brand" : "neutral"} className={cn("tabular", className)}>{score}% match</Badge>;
}

function PartRow({ part }: { part: Part }) {
  const inactive = part.score == null;
  return (
    <li className="py-3">
      <div className="flex items-baseline justify-between gap-3">
        <p className="text-[13px] font-medium">{part.label}</p>
        <p className="text-2xs text-fg-subtle tabular">
          {inactive ? "Not counted" : `${Math.round(part.score! * 100)} / 100 · ${Math.round(part.effectiveWeight * 100)}% of score`}
        </p>
      </div>
      {!inactive && <Progress value={part.score! * 100} className="mt-1.5" label={`${part.label} score`} />}
      <p className={cn("mt-1.5 text-xs", inactive ? "text-fg-subtle" : "text-fg-muted")}>{part.summary}</p>
      {part.key === "skills" && !!part.evidence?.length && (
        <ul className="mt-2 flex flex-wrap gap-1">
          {part.evidence.map((e) => (
            <li key={String(e.skill)}>
              <Badge tone={Number(e.credit) >= 1 ? "success" : Number(e.credit) > 0 ? "info" : "neutral"} title={String(e.match)}>
                {String(e.skill)}{e.required ? "" : " (preferred)"} · {String(e.match)}
              </Badge>
            </li>
          ))}
        </ul>
      )}
      {part.key === "semantic" && !!part.evidence?.length && (
        <ul className="mt-2 space-y-1.5">
          {part.evidence.filter((e) => e.text).map((e) => (
            <li key={String(e.chunkId)} className="rounded-md bg-ink-50 px-2.5 py-2 text-xs text-fg-muted">
              <span className="font-medium capitalize text-fg">{String(e.section)}</span>: {String(e.text)}
            </li>
          ))}
        </ul>
      )}
      {part.key === "experience" && !!part.evidence?.length && (
        <ul className="mt-1.5 list-inside list-disc text-xs text-fg-muted">
          {part.evidence.map((e, i) => <li key={i}>{String(e.title)} · {experienceLabel(Number(e.months))}</li>)}
        </ul>
      )}
    </li>
  );
}

/** Explanation of one applicant's score, loaded when opened (the read is audited). */
export function MatchExplanation({ applicationId, name, score }: { applicationId: string; name: string; score: number | null }) {
  const [data, setData] = useState<Explained | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(open: boolean) {
    if (!open || data) return;
    try {
      setData(await api<Explained>(`/api/v1/match/applications/${applicationId}`));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not load the explanation.");
    }
  }

  return (
    <Dialog onOpenChange={load}>
      <DialogTrigger asChild>
        <button type="button" className="rounded-xs focus-visible:outline-2 focus-visible:outline-brand-500" aria-label={`Why ${name} ${score == null ? "has no score yet" : `scored ${score}`}`}>
          <MatchBadge score={score} />
        </button>
      </DialogTrigger>
      <DrawerContent title={`Match: ${name}`} description={ADVISORY}>
        {error ? (
          <p className="text-[13px] text-danger-700">{error}</p>
        ) : !data ? (
          <div className="space-y-3"><Skeleton className="h-8" /><Skeleton className="h-24" /><Skeleton className="h-24" /></div>
        ) : data.status === "pending" ? (
          <p className="text-[13px] text-fg-muted">{data.message}</p>
        ) : (
          <>
            <div className="flex items-end justify-between">
              <p className="text-3xl font-semibold tabular">{data.score}<span className="text-base text-fg-subtle">/100</span></p>
              <p className="text-2xs text-fg-subtle">Scored {new Date(data.computedAt).toLocaleString("en-IN")}</p>
            </div>
            <ul className="mt-2 divide-y divide-line">{data.components.map((p) => <PartRow key={p.key} part={p} />)}</ul>
            <p className="mt-4 rounded-md bg-ink-50 px-3 py-2 text-2xs text-fg-muted">
              Never used: name, gender, age, photo, marital status, religion, caste or institution name.
            </p>
          </>
        )}
      </DrawerContent>
    </Dialog>
  );
}

/** Searchable candidates who have not applied, scored against the job. Recalculated on open. */
export function SuggestedCandidates({ jobId, jobTitle }: { jobId: string; jobTitle: string }) {
  const [items, setItems] = useState<Suggestion[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function load(open: boolean) {
    if (!open) return;
    setItems(null);
    setError(null);
    try {
      setItems(await api<Suggestion[]>(`/api/v1/match/jobs/${jobId}/suggestions`));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not load suggestions.");
    }
  }

  return (
    <Dialog onOpenChange={load}>
      <DialogTrigger asChild>
        <Button variant="secondary" size="sm"><Sparkles />Suggested candidates</Button>
      </DialogTrigger>
      <DrawerContent title={`Suggested for ${jobTitle}`} description="Open-to-work candidates you may search who have not applied. Advisory only.">
        {error ? (
          <p className="text-[13px] text-danger-700">{error}</p>
        ) : !items ? (
          <div className="space-y-3"><Skeleton className="h-20" /><Skeleton className="h-20" /><Skeleton className="h-20" /></div>
        ) : items.length === 0 ? (
          <p className="text-[13px] text-fg-muted">No suggestions yet. Suggestions need the job and candidate profiles to be indexed.</p>
        ) : (
          <ol className="space-y-2">
            {items.map((s) => (
              <li key={s.candidateProfileId} className="rounded-md border border-line p-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium">{s.headline ?? "Candidate"}</p>
                    <p className="text-2xs text-fg-subtle">{s.city ?? "City not stated"} · {experienceLabel(s.experienceMonths)}</p>
                  </div>
                  <MatchBadge score={s.score} />
                </div>
                <ul className="mt-2 space-y-0.5 text-xs text-fg-muted">
                  {s.components.filter((p) => p.score != null).slice(0, 3).map((p) => <li key={p.key}><span className="text-fg">{p.label}:</span> {p.summary}</li>)}
                </ul>
              </li>
            ))}
          </ol>
        )}
      </DrawerContent>
    </Dialog>
  );
}
