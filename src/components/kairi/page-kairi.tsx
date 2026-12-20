"use client";

import { usePathname } from "next/navigation";
import { MessageCircleHeart } from "lucide-react";
import { guideFor } from "@/lib/kairi/guide";
import { Kairi } from "./kairi-character";
import { useKairiOptional } from "./kairi-provider";

/**
 * Kairi at the top of every page: a little wave, the page's own greeting, and a tap to chat about it.
 * The overview page has its own larger Kairi card, so this stays out of the way there.
 */
export function PageKairi() {
  const pathname = usePathname();
  const kairi = useKairiOptional();
  if (pathname === "/app") return null;
  const guide = guideFor(pathname);
  const ask = () => kairi?.openChat(guide.name === "this page" ? "What can I do on this page?" : `What can I do on the ${guide.name} page?`);
  return (
    <button
      type="button"
      onClick={ask}
      disabled={!kairi}
      aria-label={`Ask Kairi about ${guide.name === "this page" ? "this page" : `the ${guide.name} page`}`}
      className="group -my-1 -ml-1 shrink-0 rounded-full p-0.5 outline-none transition-transform duration-300 hover:-translate-y-0.5 focus-visible:ring-2 focus-visible:ring-brand-300 disabled:cursor-default"
    >
      <Kairi expression={guide.expression} size={64} waving label="" />
    </button>
  );
}

/** Kairi's one-line hello for the page, as a small speech bubble under the title. */
export function PageKairiLine() {
  const pathname = usePathname();
  const kairi = useKairiOptional();
  if (pathname === "/app") return null;
  const guide = guideFor(pathname);
  return (
    <button
      type="button"
      onClick={() => kairi?.openChat()}
      disabled={!kairi}
      className="group mt-2 inline-flex max-w-full items-center gap-1.5 rounded-full rounded-tl-sm bg-surface/80 px-3 py-1 text-left text-[13px] font-medium text-ink-700 shadow-xs ring-1 ring-brand-100 transition hover:bg-surface hover:text-fg disabled:cursor-default classic:ring-ink-150 midnight:bg-glass midnight:ring-glass"
    >
      <span className="font-semibold text-brand-700">Kairi:</span>
      <span className="truncate">{guide.greeting}</span>
      {kairi && <MessageCircleHeart className="size-3.5 shrink-0 text-brand-500 opacity-0 transition-opacity group-hover:opacity-100" aria-hidden />}
    </button>
  );
}
