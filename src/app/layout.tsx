import type { Metadata } from "next";
import { Caveat, Inter, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { Providers } from "@/components/providers";
import { InlineScript } from "@/components/inline-script";
import { THEME_BOOT_SCRIPT } from "@/lib/theme";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const display = Plus_Jakarta_Sans({ variable: "--font-display-face", subsets: ["latin"], weight: ["500", "600", "700", "800"], display: "swap" });
// Handwritten accents, used sparingly (Kairi's sign-off, small annotations).
const hand = Caveat({ variable: "--font-hand-face", subsets: ["latin"], weight: ["600"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Talentra — Talent & workforce platform", template: "%s · Talentra" },
  description: "One workspace for candidates, employers, recruiters, consultants and placement teams.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${display.variable} ${hand.variable} h-full`} suppressHydrationWarning>
      <head>
        {/* Applies the saved look (pastel or original) before the first paint. */}
        <InlineScript html={THEME_BOOT_SCRIPT} />
      </head>
      <body className="min-h-full">
        <Providers>{children}</Providers>
        {/* Top-right so toasts never sit on top of Kairi, who lives bottom-right. */}
        <Toaster position="top-right" toastOptions={{ className: "!rounded-lg !border-line !shadow-lg !text-[13px]" }} />
      </body>
    </html>
  );
}
