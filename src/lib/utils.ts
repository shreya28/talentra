import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

const inrCompact = new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 });

/** Formats money for Indian audiences: ₹12.5 L, ₹1.2 Cr; other currencies use Intl. */
export function formatMoney(amount: number | string | null | undefined, currency = "INR", compact = false) {
  if (amount === null || amount === undefined || amount === "") return "—";
  const n = typeof amount === "string" ? Number(amount) : amount;
  if (currency === "INR" && compact) {
    if (n >= 1e7) return `₹${inrCompact.format(n / 1e7)} Cr`;
    if (n >= 1e5) return `₹${inrCompact.format(n / 1e5)} L`;
  }
  return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(n);
}

export function formatNumber(n: number) {
  return new Intl.NumberFormat("en-IN").format(n);
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

export function experienceLabel(months: number) {
  if (months < 12) return `${months} mo`;
  const y = Math.floor(months / 12);
  const m = months % 12;
  return m ? `${y} yr ${m} mo` : `${y} yr${y > 1 ? "s" : ""}`;
}

/** The instant days days before now (UTC). */
export function daysAgo(days: number) {
  return new Date(Date.now() - days * 86_400_000);
}

/** True when a date is set and already in the past. */
export function isPast(d: Date | null | undefined) {
  return !!d && d.getTime() < Date.now();
}
