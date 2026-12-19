"use client";

import { useEffect, useMemo, useState } from "react";
import { MessageCircleQuestion, Pause, Play } from "lucide-react";
import { EDGES, JOURNEYS, NODES, type ArchNode } from "@/lib/kairi/stack";
import { cn } from "@/lib/utils";
import { Kairi } from "./kairi-character";
import { useKairi } from "./kairi-provider";

const byId = Object.fromEntries(NODES.map((n) => [n.id, n])) as Record<string, ArchNode>;
const W = 150;
const H = 64;

/** Interactive diagram: click a box to learn what it does; play a journey to watch a request travel. */
export function ArchitectureExplorer() {
  const { openChat } = useKairi();
  const [selected, setSelected] = useState<string>("web");
  const [level, setLevel] = useState<"simple" | "technical">("simple");
  const [journeyId, setJourneyId] = useState<string | null>(null);
  const [step, setStep] = useState(0);
  const [playing, setPlaying] = useState(false);

  const journey = JOURNEYS.find((j) => j.id === journeyId) ?? null;

  useEffect(() => {
    if (!journey || !playing) return;
    const t = setTimeout(() => {
      if (step < journey.steps.length - 1) setStep(step + 1);
      else setPlaying(false);
    }, 2200);
    return () => clearTimeout(t);
  }, [journey, playing, step]);

  const active = journey ? journey.steps[step]?.node : selected;
  const lit = useMemo(() => {
    if (!journey) return new Set<string>();
    const s = new Set<string>();
    const nodes = journey.steps.slice(0, step + 1).map((x) => x.node);
    for (let k = 1; k < nodes.length; k++) s.add([nodes[k - 1], nodes[k]].sort().join("|"));
    return s;
  }, [journey, step]);

  function play(id: string) {
    setJourneyId(id);
    setStep(0);
    setPlaying(true);
  }

  const node = byId[active ?? "web"];

  return (
    <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 rounded-xl border border-glass bg-surface/80 p-3 shadow-sm ring-1 ring-ink-150/70 sm:p-5">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-wider text-fg-muted">Watch a request travel:</span>
          {JOURNEYS.map((j) => (
            <button
              key={j.id}
              onClick={() => play(j.id)}
              aria-pressed={journeyId === j.id}
              className={cn(
                "rounded-full px-3 py-1 text-xs font-semibold ring-1 transition-colors",
                journeyId === j.id ? "bg-navy-900 text-on-accent ring-navy-900" : "bg-surface text-ink-700 ring-ink-200 hover:bg-brand-50",
              )}
            >
              {j.label}
            </button>
          ))}
          {journey && (
            <button
              onClick={() => (step >= journey.steps.length - 1 && !playing ? play(journey.id) : setPlaying((p) => !p))}
              className="ml-auto inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold text-brand-700 hover:bg-brand-50"
              aria-label={playing ? "Pause the journey" : "Play the journey"}
            >
              {playing ? <Pause className="size-3.5" /> : <Play className="size-3.5" />} {playing ? "Pause" : "Replay"}
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <svg viewBox="0 0 1000 540" className="min-w-[640px]" role="group" aria-label="Talentra architecture diagram">
            <defs>
              <pattern id="arch-dots" width="22" height="22" patternUnits="userSpaceOnUse">
                <circle cx="2" cy="2" r="1.3" fill="#e4dcea" className="midnight:fill-[#34324d]" />
              </pattern>
            </defs>
            <rect width="1000" height="540" rx="18" fill="url(#arch-dots)" />
            {EDGES.map(([a, b]) => {
              const A = byId[a];
              const B = byId[b];
              const on = lit.has([a, b].sort().join("|"));
              const d = `M${A.x} ${A.y + H / 2} C${A.x} ${(A.y + B.y) / 2 + 20}, ${B.x} ${(A.y + B.y) / 2 - 20}, ${B.x} ${B.y - H / 2}`;
              return (
                <g key={`${a}-${b}`}>
                  <path d={d} fill="none" stroke={on ? "#8f78e3" : "#d8cff0"} strokeWidth={on ? 3.5 : 2.5} strokeLinecap="round" className={on ? undefined : "midnight:stroke-[#3f3a62]"} />
                  <path d={d} fill="none" stroke={on ? "#f28dbb" : "#b9a7f5"} strokeWidth="2.5" strokeLinecap="round" strokeDasharray="2 14" className="arch-flow" opacity={on ? 1 : 0.55} />
                </g>
              );
            })}
            {NODES.map((n) => {
              const isActive = n.id === active;
              const inJourney = journey?.steps.some((s, k) => s.node === n.id && k <= step);
              return (
                <g
                  key={n.id}
                  role="button"
                  tabIndex={0}
                  aria-label={`${n.label}: ${n.sub}`}
                  aria-pressed={isActive}
                  onClick={() => {
                    setJourneyId(null);
                    setPlaying(false);
                    setSelected(n.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setJourneyId(null);
                      setSelected(n.id);
                    }
                  }}
                  className="cursor-pointer outline-none [&:focus-visible>rect:first-of-type]:stroke-brand-600"
                  style={{ transform: isActive ? "translateY(-3px)" : undefined, transition: "transform 200ms ease" }}
                >
                  {isActive && <rect x={n.x - W / 2 - 6} y={n.y - H / 2 - 6} width={W + 12} height={H + 12} rx="20" fill="#b9a7f5" opacity="0.28" className="arch-pulse" />}
                  <rect
                    x={n.x - W / 2}
                    y={n.y - H / 2}
                    width={W}
                    height={H}
                    rx="16"
                    fill={n.colour}
                    stroke={isActive || inJourney ? "#6e55cb" : "#ffffff"}
                    className={isActive || inJourney ? "midnight:stroke-[#b9a7f5]" : "midnight:stroke-[#3a3658]"}
                    strokeWidth={isActive ? 3 : 2}
                    style={{ filter: "drop-shadow(0 6px 10px rgb(68 48 120 / 0.12))" }}
                  />
                  <text x={n.x} y={n.y - 4} textAnchor="middle" className="fill-[#28243a] font-display text-[17px] font-bold">{n.label}</text>
                  <text x={n.x} y={n.y + 16} textAnchor="middle" className="fill-[#443e55] text-[11.5px]">{n.sub}</text>
                </g>
              );
            })}
          </svg>
        </div>
        {journey && (
          <ol className="mt-3 grid gap-1.5 sm:grid-cols-2" aria-live="polite">
            {journey.steps.map((s, k) => (
              <li
                key={k}
                className={cn(
                  "flex gap-2 rounded-lg px-3 py-2 text-[13px] transition-colors",
                  k === step ? "bg-brand-50 text-fg ring-1 ring-brand-200" : k < step ? "text-ink-600" : "text-fg-subtle",
                )}
              >
                <span className={cn("grid size-5 shrink-0 place-items-center rounded-full text-[11px] font-bold", k <= step ? "bg-brand-600 text-on-accent" : "bg-ink-150 text-ink-500")}>{k + 1}</span>
                <button className="text-left" onClick={() => { setPlaying(false); setStep(k); }}>{s.text}</button>
              </li>
            ))}
          </ol>
        )}
      </div>

      <aside className="rounded-xl border border-glass bg-surface/85 shadow-sm ring-1 ring-ink-150/70" aria-live="polite">
        <div className="pastel-wash flex items-center gap-3 rounded-t-xl px-4 py-3">
          <Kairi expression={level === "simple" ? "explaining" : "thinking"} size={60} />
          <div>
            <p className="text-2xs font-semibold uppercase tracking-wider text-brand-700">Kairi explains</p>
            <h3 className="font-display text-lg font-extrabold leading-tight text-fg">{node.label}</h3>
            <p className="text-xs text-ink-600">{node.sub}</p>
          </div>
        </div>
        <div className="p-4">
          <div className="mb-3 flex gap-1 rounded-lg bg-ink-100 p-1" role="radiogroup" aria-label="Explanation level">
            {(["simple", "technical"] as const).map((l) => (
              <button
                key={l}
                role="radio"
                aria-checked={level === l}
                onClick={() => setLevel(l)}
                className={cn("flex-1 rounded-md py-1.5 text-xs font-semibold capitalize", level === l ? "bg-surface text-brand-700 shadow-xs" : "text-fg-muted")}
              >
                {l === "simple" ? "Beginner-friendly" : "Technical"}
              </button>
            ))}
          </div>
          <p className="text-[14px] leading-relaxed text-ink-700">{level === "simple" ? node.simple : node.technical}</p>
          <button
            onClick={() => openChat(`In ${level === "simple" ? "simple words" : "technical detail"}, explain the "${node.label}" part of Talentra's architecture and how it talks to the other parts.`)}
            className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-gradient-to-r from-brand-50 to-pink/50 px-3 py-2 text-[13px] font-semibold text-brand-700 ring-1 ring-brand-100 hover:brightness-[1.02]"
          >
            <MessageCircleQuestion className="size-4" /> Ask Kairi to go deeper
          </button>
          <p className="mt-4 rounded-lg bg-butter/50 px-3 py-2 text-xs leading-relaxed text-ink-700">
            Think of the website as the face, the APIs as the brain, the database as the memory, and me as the friendly voice helping it all make sense!
          </p>
        </div>
      </aside>
    </div>
  );
}
