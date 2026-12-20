"use client";

import { MessageCircleHeart, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Kairi, type KairiExpression } from "./kairi-character";
import { useKairi } from "./kairi-provider";

/**
 * Kairi's card at the top of the dashboard. The insight line is worked out on the server from the
 * user's real numbers (no AI call, nothing invented); the buttons start the tour or open the chat.
 */
const SUN = " ☀️";

export function KairiWelcome({ title, insight, expression = "happy", ask }: { title: string; insight: string; expression?: KairiExpression; ask: string }) {
  const sunny = title.endsWith(SUN);
  const { startTour, openChat } = useKairi();
  return (
    <section
      aria-label="Kairi"
      className="pastel-wash relative mb-6 flex flex-col gap-4 overflow-hidden rounded-xl border border-glass px-5 py-5 shadow-sm sm:flex-row sm:items-center sm:px-6"
    >
      <span aria-hidden className="animate-drift pointer-events-none absolute -right-6 -top-8 size-32 rounded-full bg-surface/40 blur-2xl" />
      <Kairi expression={expression} size={96} waving followPointer label="Kairi" />
      <div className="relative min-w-0 flex-1">
        <p className="font-display text-xl font-extrabold tracking-tight text-fg">
          {sunny ? title.slice(0, -SUN.length) : title}
          {/* The morning sun becomes a moon in Midnight Serenity */}
          {sunny && (
            <>
              {" "}
              <span className="midnight:hidden">☀️</span>
              <span className="hidden midnight:inline">🌙</span>
            </>
          )}
        </p>
        <p className="mt-1 max-w-2xl text-[14px] leading-relaxed text-ink-700">{insight}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="accent" size="sm" onClick={startTour}>
            <Sparkles /> Take a Tour with Kairi
          </Button>
          <Button variant="secondary" size="sm" onClick={() => openChat(ask)}>
            <MessageCircleHeart /> Ask Kairi
          </Button>
        </div>
      </div>
    </section>
  );
}
