"use client";

import { useSyncExternalStore } from "react";
import { DropdownMenu as M } from "radix-ui";
import { Check, Moon, Palette, Sun, type LucideIcon } from "lucide-react";
import { Menu, MenuContent, MenuLabel, MenuTrigger } from "@/components/ui/overlay";
import { THEME_KEY, isTheme, type Theme } from "@/lib/theme";
import { cn } from "@/lib/utils";

function read(): Theme {
  const t = document.documentElement.dataset.theme;
  return isTheme(t) ? t : "kairi";
}

function subscribe(onChange: () => void) {
  const obs = new MutationObserver(onChange);
  obs.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  return () => obs.disconnect();
}

/** The look in use. Renders as "kairi" on the server, then follows the page's data-theme attribute. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, read, () => "kairi" as Theme);
}

/** Applies a look to the whole app, without reloading, and remembers it in this browser. */
export function setTheme(theme: Theme) {
  const root = document.documentElement;
  const apply = () => {
    if (theme === "kairi") delete root.dataset.theme;
    else root.dataset.theme = theme;
  };
  const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // A cross-fade between the two looks where the browser supports it; otherwise an instant switch.
  if (!reduce && "startViewTransition" in document) document.startViewTransition(apply);
  else apply();
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* private mode: the choice lasts for this page view */
  }
}

type Option = {
  id: Theme;
  name: string;
  hint: string;
  icon: LucideIcon;
  /** Fixed colours for the little preview, so each option shows its own look whatever is active. */
  preview: { canvas: string; sidebar: string; card: string; line: string; accent: string; soft: string; text: string };
};

const OPTIONS: Option[] = [
  {
    id: "kairi",
    name: "Pastel",
    hint: "Kairi's soft, bright pastels",
    icon: Sun,
    preview: { canvas: "#fffcfa", sidebar: "#f5effe", card: "#ffffff", line: "#eee8f1", accent: "#8f78e3", soft: "#ffd6e7", text: "#cdc3d6" },
  },
  {
    id: "classic",
    name: "Original",
    hint: "The first Talentra design",
    icon: Palette,
    preview: { canvas: "#f7f8fb", sidebar: "#0b1229", card: "#ffffff", line: "#e6e9f0", accent: "#5b63f0", soft: "#dfe4ff", text: "#c2c8d6" },
  },
  {
    id: "midnight",
    name: "Midnight Serenity",
    hint: "Your career journey, under softer skies",
    icon: Moon,
    preview: { canvas: "#151522", sidebar: "#191929", card: "#27273b", line: "#34324d", accent: "#b9a7f5", soft: "#3b2c41", text: "#534f70" },
  },
];

function Preview({ p, night }: { p: Option["preview"]; night?: boolean }) {
  return (
    <span
      aria-hidden
      className="relative flex h-10 w-14 shrink-0 overflow-hidden rounded-sm ring-1 ring-line-strong"
      style={{ background: p.canvas }}
    >
      <span className="h-full w-3.5" style={{ background: p.sidebar }} />
      <span className="flex flex-1 flex-col gap-1 p-1.5">
        <span className="h-1 w-6 rounded-full" style={{ background: p.text }} />
        <span className="flex flex-1 items-end gap-1 rounded-[3px] p-1" style={{ background: p.card, boxShadow: `inset 0 0 0 1px ${p.line}` }}>
          <span className="h-2 w-3 rounded-[2px]" style={{ background: p.accent }} />
          <span className="h-1.5 w-3 rounded-[2px]" style={{ background: p.soft }} />
        </span>
      </span>
      {night && <span className="absolute right-1 top-1 size-[3px] rounded-full bg-[#f1eff8]/80" />}
    </span>
  );
}

/**
 * The appearance picker: Pastel, Original or Midnight Serenity. A small button showing the current look,
 * opening a menu with a preview of each. `compact` shows the icon only.
 */
export function ThemeToggle({ className, compact }: { className?: string; compact?: boolean }) {
  const theme = useTheme();
  const current = OPTIONS.find((o) => o.id === theme) ?? OPTIONS[0];
  const Icon = current.icon;
  return (
    <Menu modal={false}>
      <MenuTrigger asChild>
        <button
          type="button"
          aria-label={`Appearance: ${current.name}. Change look`}
          title="Change look"
          className={cn(
            "inline-flex h-8 items-center gap-1.5 rounded-md border border-line-strong bg-surface/90 px-2.5 text-[13px] font-semibold text-fg shadow-xs transition-colors hover:bg-brand-50 data-[state=open]:bg-brand-50",
            className,
          )}
        >
          <Icon key={current.id} className="size-4 text-brand-600 motion-safe:animate-pop" />
          {!compact && <span>{current.id === "midnight" ? "Midnight" : current.name}</span>}
        </button>
      </MenuTrigger>
      <MenuContent className="w-72 p-1.5">
        <MenuLabel>Appearance</MenuLabel>
        <M.RadioGroup value={theme} onValueChange={(v) => isTheme(v) && setTheme(v)}>
          {OPTIONS.map((o) => {
            const OptIcon = o.icon;
            return (
              <M.RadioItem
                key={o.id}
                value={o.id}
                className="group flex cursor-pointer select-none items-center gap-3 rounded-md px-2 py-2 outline-none transition-colors data-[highlighted]:bg-ink-100 data-[state=checked]:bg-brand-50"
              >
                <Preview p={o.preview} night={o.id === "midnight"} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-fg">
                    <OptIcon className="size-3.5 text-brand-600" aria-hidden />
                    {o.name}
                  </span>
                  <span className="mt-0.5 block text-xs leading-snug text-fg-muted">{o.hint}</span>
                </span>
                <M.ItemIndicator className="grid size-5 shrink-0 place-items-center rounded-full bg-brand-600 text-on-accent">
                  <Check className="size-3" strokeWidth={3} aria-hidden />
                </M.ItemIndicator>
              </M.RadioItem>
            );
          })}
        </M.RadioGroup>
      </MenuContent>
    </Menu>
  );
}
