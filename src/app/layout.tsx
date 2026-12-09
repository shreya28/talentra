import type { Metadata } from "next";
import { Inter, Plus_Jakarta_Sans } from "next/font/google";
import { Toaster } from "sonner";
import { Providers } from "@/components/providers";
import "./globals.css";

const inter = Inter({ variable: "--font-inter", subsets: ["latin"], display: "swap" });
const display = Plus_Jakarta_Sans({ variable: "--font-display-face", subsets: ["latin"], weight: ["500", "600", "700"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "Talentra — Talent & workforce platform", template: "%s · Talentra" },
  description: "One workspace for candidates, employers, recruiters, consultants and placement teams.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-IN" className={`${inter.variable} ${display.variable} h-full`}>
      <body className="min-h-full">
        <Providers>{children}</Providers>
        <Toaster position="bottom-right" toastOptions={{ className: "!rounded-lg !border-line !shadow-lg !text-[13px]" }} />
      </body>
    </html>
  );
}
