import { cn } from "@/lib/utils";

/** Talentra mark: two offset bars forming a stylised "T" — a person (top) supported by a platform (stem). */
export function LogoMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={cn("size-7", className)} aria-hidden>
      <rect width="32" height="32" rx="8" fill="#0b1229" />
      <rect x="7" y="8" width="18" height="4.5" rx="2.25" fill="#ffffff" />
      <rect x="13.75" y="14.5" width="4.5" height="10" rx="2.25" fill="#7a86f8" />
      <circle cx="23.5" cy="21.5" r="2.25" fill="#7a86f8" opacity="0.55" />
    </svg>
  );
}

export function Logo({ className, inverted }: { className?: string; inverted?: boolean }) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LogoMark />
      <span className={cn("font-display text-[17px] font-semibold tracking-[-0.02em]", inverted ? "text-white" : "text-navy-900")}>
        Talentra
      </span>
    </span>
  );
}
