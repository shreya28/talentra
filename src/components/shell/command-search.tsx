"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { CornerDownLeft, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import type { NavSection } from "./nav-config";

/** ⌘K / Ctrl+K command palette over the user's own navigation. */
export function CommandSearch({ nav }: { nav: NavSection[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [index, setIndex] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);

  const items = useMemo(() => nav.flatMap((s) => s.items).filter((i) => i.ready !== false), [nav]);
  const results = useMemo(() => {
    const term = q.trim().toLowerCase();
    return term ? items.filter((i) => i.label.toLowerCase().includes(term)) : items;
  }, [items, q]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);


  function go(href: string) {
    setOpen(false);
    setQ("");
    router.push(href);
  }

  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="flex h-8 w-full max-w-xs items-center gap-2 rounded-md border border-line-strong bg-ink-50 px-2.5 text-[13px] text-fg-subtle transition-colors hover:border-ink-300 hover:bg-surface"
      >
        <Search className="size-3.5" />
        <span className="flex-1 text-left">Jump to…</span>
        <kbd className="hidden rounded-xs border border-line-strong bg-surface px-1 font-sans text-[10px] text-fg-muted sm:inline">Ctrl K</kbd>
      </button>
      <D.Root open={open} onOpenChange={setOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-50 bg-navy-950/30 data-[state=open]:animate-fade-in" />
          <D.Content className="fixed left-1/2 top-[18vh] z-50 w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-line bg-surface shadow-lg data-[state=open]:animate-fade-in">
            <D.Title className="sr-only">Jump to a page</D.Title>
            <D.Description className="sr-only">Type to filter pages, use arrow keys and Enter to open.</D.Description>
            <div className="flex items-center gap-2 border-b border-line px-4">
              <Search className="size-4 text-fg-subtle" />
              <input
                autoFocus
                value={q}
                onChange={(e) => { setQ(e.target.value); setIndex(0); }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") { e.preventDefault(); setIndex((i) => Math.min(i + 1, results.length - 1)); }
                  if (e.key === "ArrowUp") { e.preventDefault(); setIndex((i) => Math.max(i - 1, 0)); }
                  if (e.key === "Enter" && results[index]) go(results[index].href);
                }}
                placeholder="Search pages…"
                role="combobox"
                aria-expanded
                aria-controls="cmd-results"
                aria-activedescendant={results[index] ? `cmd-${index}` : undefined}
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-subtle"
              />
            </div>
            <ul id="cmd-results" role="listbox" ref={listRef} className="max-h-80 overflow-y-auto p-1.5">
              {results.length === 0 && <li className="px-3 py-6 text-center text-[13px] text-fg-muted">No matching pages</li>}
              {results.map((r, i) => (
                <li
                  id={`cmd-${i}`}
                  key={r.href}
                  role="option"
                  aria-selected={i === index}
                  onMouseEnter={() => setIndex(i)}
                  onClick={() => go(r.href)}
                  className={cn("flex cursor-pointer items-center justify-between rounded-md px-3 py-2 text-[13px]", i === index ? "bg-ink-100 text-fg" : "text-ink-600")}
                >
                  {r.label}
                  {i === index && <CornerDownLeft className="size-3.5 text-fg-subtle" />}
                </li>
              ))}
            </ul>
          </D.Content>
        </D.Portal>
      </D.Root>
    </>
  );
}
