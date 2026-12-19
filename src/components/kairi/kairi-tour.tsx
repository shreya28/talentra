"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, RotateCcw, X } from "lucide-react";
import type { NavSection } from "@/components/shell/nav-config";
import { PAGE_GUIDES } from "@/lib/kairi/guide";
import { cn } from "@/lib/utils";
import { Kairi, type KairiExpression } from "./kairi-character";
import { useKairi } from "./kairi-provider";
import { KairiSignOff } from "./kairi-sign-off";

type Step = {
  id: string;
  title: string;
  text: string;
  expression: KairiExpression;
  /** CSS selector of the real element to spotlight; null centres Kairi on screen. */
  target: string | null;
  /** Used on small screens, where the sidebar is tucked into the menu. */
  fallbackTarget?: string;
  href?: string;
};

/** The tour is built from the user's own navigation, so it only ever points at pages they really have. */
export function buildSteps(nav: NavSection[], firstName: string): Step[] {
  const seen = new Set<string>();
  const pages: Step[] = [];
  for (const section of nav) {
    for (const item of section.items) {
      if (item.ready === false || seen.has(item.href)) continue;
      seen.add(item.href);
      const g = PAGE_GUIDES[item.href];
      if (!g || !g.tour) continue;
      pages.push({
        id: item.href,
        title: item.label,
        text: g.tour,
        expression: g.expression,
        target: `[data-tour="nav:${item.href}"]`,
        fallbackTarget: '[data-tour="menu"]',
        href: item.href,
      });
    }
  }
  return [
    {
      id: "welcome",
      title: `Hey ${firstName}, I'm Kairi!`,
      text: "Your little guide to big career moves. Let me show you around. It takes about a minute, and you can skip whenever you like.",
      expression: "excited",
      target: null,
    },
    {
      id: "workspace",
      title: "Your workspace",
      text: "This is you: the workspace you're in and your role. Talentra shows each role only what it needs, so your menu is made just for you.",
      expression: "happy",
      target: '[data-tour="workspace"]',
      fallbackTarget: '[data-tour="account"]',
    },
    ...pages,
    {
      id: "search",
      title: "Jump anywhere",
      text: "In a hurry? Search here (or press Ctrl+K) to jump straight to any page.",
      expression: "curious",
      target: '[data-tour="search"]',
    },
    {
      id: "notifications",
      title: "Notifications",
      text: "The little bell keeps count of updates you haven't seen yet: status changes, interviews, offers.",
      expression: "happy",
      target: '[data-tour="notifications"]',
    },
    {
      id: "kairi",
      title: "And finally… me!",
      text: "Tap me any time. In Companion mode I help with careers and explain whatever page you're on; switch to Expert mode and I'll explain how Talentra is built. I'm a real AI, so I think before I talk!",
      expression: "celebrating",
      target: '[data-tour="kairi"]',
    },
  ];
}

function visible(selector: string | undefined): HTMLElement | null {
  if (!selector) return null;
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

type Rect = { top: number; left: number; width: number; height: number };
const PAD = 6;

export function KairiTour({ nav, firstName, onClose }: { nav: NavSection[]; firstName: string; onClose: () => void }) {
  const steps = useMemo(() => buildSteps(nav, firstName), [nav, firstName]);
  const { celebrate } = useKairi();
  const [i, setI] = useState(0);
  const [done, setDone] = useState(false);
  const [rect, setRect] = useState<Rect | null>(null);
  const [viaMenu, setViaMenu] = useState(false);
  const card = useRef<HTMLDivElement>(null);
  const step = steps[i];

  const measure = useCallback(() => {
    if (done || !step.target) {
      setRect(null);
      return;
    }
    let el = visible(step.target);
    let menu = false;
    if (!el && step.fallbackTarget) {
      el = visible(step.fallbackTarget);
      menu = !!el;
    }
    setViaMenu(menu);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: r.height + PAD * 2 });
  }, [step, done]);

  // Bring the element into view (sidebar items can be scrolled away), then measure.
  useLayoutEffect(() => {
    const el = !done && step.target ? visible(step.target) : null;
    el?.scrollIntoView({ block: "nearest", behavior: "auto" });
    const frame = requestAnimationFrame(measure);
    return () => cancelAnimationFrame(frame);
  }, [step, done, measure]);

  useEffect(() => {
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => {
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", measure, true);
    };
  }, [measure]);

  useEffect(() => {
    card.current?.focus();
  }, [i, done]);

  const next = useCallback(() => {
    if (i < steps.length - 1) setI(i + 1);
    else {
      setDone(true);
      celebrate();
    }
  }, [i, steps.length, celebrate]);
  const prev = useCallback(() => (done ? setDone(false) : setI((v) => Math.max(0, v - 1))), [done]);
  const restart = () => {
    setDone(false);
    setI(0);
  };

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight" && !done) next();
      else if (e.key === "ArrowLeft") prev();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [next, prev, onClose, done]);

  // Place the card beside the spotlight when there is room, otherwise below or above it.
  const place = useMemo(() => {
    if (!rect || typeof window === "undefined") return null;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const W = Math.min(380, vw - 24);
    const H = 300;
    if (vw < 640) return null; // small screens: bottom sheet
    if (rect.left + rect.width + 16 + W < vw) {
      return { left: rect.left + rect.width + 16, top: Math.max(12, Math.min(rect.top + rect.height / 2 - H / 2, vh - H - 12)), width: W };
    }
    const left = Math.max(12, Math.min(rect.left + rect.width / 2 - W / 2, vw - W - 12));
    if (rect.top + rect.height + 16 + H < vh) return { left, top: rect.top + rect.height + 16, width: W };
    return { left, top: Math.max(12, rect.top - H - 16), width: W };
  }, [rect]);

  const total = steps.length;
  const title = done ? "Tour complete!" : step.title;
  const text = done
    ? "You've seen the whole place. Go explore, and remember I'm one tap away whenever you need a hand."
    : viaMenu && step.href
      ? `Open the menu (top left) to find this one. ${step.text}`
      : step.text;

  return (
    <div className="fixed inset-0 z-[80]" role="presentation">
      {/* Dim everything; the spotlight is a hole made by a huge shadow around the target. */}
      {rect && !done ? (
        <div
          aria-hidden
          className="pointer-events-none fixed rounded-lg ring-2 ring-brand-300 transition-all duration-300 ease-out"
          style={{ ...rect, boxShadow: "0 0 0 9999px rgb(40 36 58 / 0.55), 0 0 0 6px rgb(185 167 245 / 0.35)" }}
        />
      ) : (
        <div aria-hidden className="fixed inset-0 bg-scrim/55 backdrop-blur-[2px] transition-opacity" />
      )}
      {/* Clicks outside the card do nothing during the tour (the page underneath stays as it was). */}
      <div className="fixed inset-0" onClick={(e) => e.stopPropagation()} />

      <div
        ref={card}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kairi-tour-title"
        aria-describedby="kairi-tour-text"
        className={cn(
          "fixed z-[81] outline-none transition-[top,left] duration-300 ease-out",
          place ? "" : "inset-x-3 bottom-3 sm:inset-x-auto sm:left-1/2 sm:top-1/2 sm:bottom-auto sm:w-[420px] sm:-translate-x-1/2 sm:-translate-y-1/2",
        )}
        style={place ?? undefined}
      >
        <div key={done ? "done" : step.id} className="kairi-bubble overflow-hidden rounded-xl border border-glass bg-warm-white shadow-lg ring-1 ring-brand-100">
          <div className="pastel-wash flex items-center gap-3 px-4 pb-2 pt-3">
            <Kairi expression={done ? "celebrating" : step.expression} size={64} waving={i === 0 && !done} />
            <div className="min-w-0 flex-1">
              <p className="text-2xs font-semibold uppercase tracking-wider text-brand-700">
                {done ? "All done" : `Step ${i + 1} of ${total}`}
              </p>
              <h2 id="kairi-tour-title" className="font-display text-lg font-extrabold leading-tight text-fg">{title}</h2>
            </div>
            <button onClick={onClose} aria-label="Skip the tour" title="Skip the tour" className="grid size-8 place-items-center self-start rounded-md text-ink-600 hover:bg-surface/70">
              <X className="size-4" />
            </button>
          </div>
          <div className="px-4 pb-4 pt-3">
            <p id="kairi-tour-text" className="text-[14px] leading-relaxed text-ink-700">{text}</p>
            {done && <KairiSignOff className="mt-2 font-hand text-xl leading-tight text-brand-700" />}
            {!done && step.href && (
              <Link href={step.href} onClick={onClose} className="mt-2 inline-block text-[13px] font-semibold text-brand-700 underline-offset-4 hover:underline">
                Take me there →
              </Link>
            )}

            <div className="mt-4 flex gap-1" aria-hidden>
              {steps.map((s, n) => (
                <span key={s.id} className={cn("h-1.5 flex-1 rounded-full transition-colors", done || n <= i ? "bg-gradient-to-r from-brand-400 to-blush" : "bg-ink-150")} />
              ))}
            </div>

            <div className="mt-4 flex items-center gap-2">
              {done ? (
                <>
                  <button onClick={restart} className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold text-fg hover:bg-brand-50">
                    <RotateCcw className="size-4" /> Restart tour
                  </button>
                  <button onClick={onClose} className="ml-auto inline-flex h-9 items-center rounded-md bg-navy-900 px-4 text-sm font-semibold text-on-accent hover:bg-navy-800">
                    Finish tour
                  </button>
                </>
              ) : (
                <>
                  <button
                    onClick={prev}
                    disabled={i === 0}
                    className="inline-flex h-9 items-center gap-1.5 rounded-md border border-line-strong bg-surface px-3 text-sm font-semibold text-fg hover:bg-brand-50 disabled:opacity-40"
                  >
                    <ArrowLeft className="size-4" /> Previous
                  </button>
                  <button onClick={onClose} className="h-9 px-2 text-sm font-medium text-fg-muted hover:text-fg">Skip</button>
                  <button onClick={next} className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-md bg-navy-900 px-4 text-sm font-semibold text-on-accent hover:bg-navy-800">
                    {i === total - 1 ? "Finish" : "Next"} <ArrowRight className="size-4" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
