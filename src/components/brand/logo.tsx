import { cn } from "@/lib/utils";

/** Talentra mark: a stylised "T" (a person on a platform) on a soft lavender-to-pink tile. */
export function LogoMark({ className }: { className?: string }) {
  return (
    <>
    <svg viewBox="0 0 32 32" className={cn("size-8 classic:hidden", className)} aria-hidden>
      <defs>
        <linearGradient id="talentra-mark" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#c9b8fb" />
          <stop offset="100%" stopColor="#ffbfd9" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="10" fill="url(#talentra-mark)" />
      <rect x="7" y="8" width="18" height="4.5" rx="2.25" fill="#28243a" />
      <rect x="13.75" y="14.5" width="4.5" height="10" rx="2.25" fill="#ffffff" />
      <circle cx="23.5" cy="21.5" r="2.25" fill="#ffffff" opacity="0.8" />
    </svg>
    {/* The original mark, shown in the original theme */}
    <svg viewBox="0 0 32 32" className={cn("hidden size-8 classic:block", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0b1229" stroke="#ffffff" strokeOpacity="0.12" />
      <rect x="7" y="8" width="18" height="4.5" rx="2.25" fill="#ffffff" />
      <rect x="13.75" y="14.5" width="4.5" height="10" rx="2.25" fill="#7a86f8" />
      <circle cx="23.5" cy="21.5" r="2.25" fill="#7a86f8" opacity="0.55" />
    </svg>
    </>
  );
}

/** `onDark="classic"` turns the wordmark white only in the original theme (its sidebar is navy). */
export function Logo({ className, inverted, onDark }: { className?: string; inverted?: boolean; onDark?: "classic" }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className={cn("font-display text-[18px] font-bold tracking-[-0.02em]", inverted ? "text-white" : "text-fg", onDark === "classic" && "classic:text-white")}>
        Talentra
      </span>
    </span>
  );
}
