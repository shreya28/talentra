"use client";

import { Kairi } from "./kairi-character";
import { useKairiOptional } from "./kairi-provider";

/** A small Kairi at the foot of the sidebar: always one tap away, on every page. */
export function SidebarKairi({ onNavigate }: { onNavigate?: () => void }) {
  const kairi = useKairiOptional();
  if (!kairi) return null;
  return (
    <div className="relative shrink-0 px-3 pb-3">
      <button
        type="button"
        onClick={() => {
          onNavigate?.();
          kairi.openChat();
        }}
        className="group flex w-full items-center gap-2.5 rounded-2xl bg-surface/75 p-2 pr-3 text-left shadow-xs ring-1 ring-brand-100 transition hover:-translate-y-0.5 hover:bg-surface hover:shadow-sm classic:bg-white/[0.06] classic:ring-white/10 classic:hover:bg-white/10 midnight:bg-glass midnight:ring-glass"
      >
        <Kairi expression="happy" size={40} floating={false} className="transition-transform duration-300 group-hover:scale-110" />
        <span className="min-w-0">
          <span className="block text-[13px] font-bold text-fg classic:text-white">Need a hand?</span>
          <span className="block truncate text-xs text-fg-muted classic:text-white/65">Ask Kairi anything 🌸</span>
        </span>
      </button>
    </div>
  );
}
