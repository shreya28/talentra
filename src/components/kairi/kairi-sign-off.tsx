"use client";

import { useTheme } from "@/components/theme-toggle";
import { KAIRI_MIDNIGHT, KAIRI_SIGN_OFF } from "@/lib/kairi/guide";

/** Kairi's sign-off line: the calmer night version in Midnight Serenity. */
export function KairiSignOff({ className }: { className?: string }) {
  const theme = useTheme();
  return <p className={className}>{theme === "midnight" ? KAIRI_MIDNIGHT.signOff : KAIRI_SIGN_OFF}</p>;
}
