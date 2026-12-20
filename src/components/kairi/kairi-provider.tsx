"use client";

import { createContext, useCallback, useContext, useMemo, useRef, useState } from "react";
import type { NavSection } from "@/components/shell/nav-config";
import { KairiCompanion, type AskKairi } from "./kairi-companion";
import { KairiTour } from "./kairi-tour";

type KairiApi = {
  /** Open the chat, optionally sending a first question straight away. */
  openChat: (question?: string) => void;
  startTour: () => void;
  celebrate: () => void;
  tourActive: boolean;
};

const Ctx = createContext<KairiApi | null>(null);

export function useKairi(): KairiApi {
  const v = useContext(Ctx);
  if (!v) throw new Error("useKairi must be used inside <KairiProvider>");
  return v;
}

/** The same API, or null outside the signed-in app (for components that also render elsewhere). */
export function useKairiOptional(): KairiApi | null {
  return useContext(Ctx);
}

/** Session storage keys Kairi uses; cleared on sign-out so the next person on this browser starts fresh. */
export const KAIRI_STORAGE_KEYS = ["kairi:chat:v1", "kairi:mode:v1", "kairi:greeted:v1"];

export function KairiProvider({ firstName, nav, children }: { firstName: string; nav: NavSection[]; children: React.ReactNode }) {
  const ask = useRef<AskKairi | null>(null);
  const [tourActive, setTourActive] = useState(false);
  const [confetti, setConfetti] = useState(0);

  const register = useCallback((fn: AskKairi) => {
    ask.current = fn;
  }, []);
  const openChat = useCallback((question?: string) => ask.current?.(question), []);
  const startTour = useCallback(() => setTourActive(true), []);
  const celebrate = useCallback(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    setConfetti((c) => c + 1);
  }, []);

  const api = useMemo(() => ({ openChat, startTour, celebrate, tourActive }), [openChat, startTour, celebrate, tourActive]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <KairiCompanion firstName={firstName} register={register} hidden={tourActive} />
      {tourActive && <KairiTour nav={nav} firstName={firstName} onClose={() => setTourActive(false)} />}
      {confetti > 0 && <Confetti key={confetti} onDone={() => setConfetti(0)} />}
    </Ctx.Provider>
  );
}

const COLOURS = ["#b9a7f5", "#ffb8d4", "#fff0b3", "#a6e6c3", "#a9dcff", "#ffc9a8"];

function Confetti({ onDone }: { onDone: () => void }) {
  const pieces = useMemo(
    () =>
      Array.from({ length: 70 }, (_, i) => ({
        left: `${(i * 37) % 100}%`,
        delay: `${(i % 14) * 45}ms`,
        dx: `${((i * 53) % 160) - 80}px`,
        rot: `${360 + ((i * 97) % 540)}deg`,
        colour: COLOURS[i % COLOURS.length],
        round: i % 3 === 0,
      })),
    [],
  );
  return (
    <div className="kairi-confetti" aria-hidden onAnimationEnd={(e) => e.target === e.currentTarget.lastElementChild && onDone()}>
      {pieces.map((p, i) => (
        <i
          key={i}
          style={
            {
              left: p.left,
              animationDelay: p.delay,
              background: p.colour,
              borderRadius: p.round ? "999px" : undefined,
              "--dx": p.dx,
              "--rot": p.rot,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
