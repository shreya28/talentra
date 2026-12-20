"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Sparkles } from "lucide-react";
import { api, ApiClientError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

type Account = "candidate" | "recruiter" | "employer";

/** One-click sign-in to the fictional demo accounts: no email or password to type. */
export function DemoSignIn({ next, onError }: { next: string; onError: (message: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState<Account | null>(null);

  async function go(account: Account) {
    setBusy(account);
    try {
      await api("/api/auth/demo", { method: "POST", body: { account } });
      router.replace(next);
      router.refresh();
    } catch (e) {
      setBusy(null);
      onError(e instanceof ApiClientError ? e.message : "Could not open the demo. Check your connection and try again.");
    }
  }

  return (
    <div className="flex flex-col items-center gap-2">
      <button
        type="button"
        onClick={() => go("candidate")}
        disabled={!!busy}
        className="flex h-12 w-full items-center justify-center gap-2.5 rounded-full bg-ink-900 text-[15px] font-semibold text-white shadow-md transition hover:-translate-y-0.5 hover:bg-ink-800 hover:shadow-lg disabled:translate-y-0 disabled:opacity-70 classic:bg-navy-900 midnight:bg-[#b9a7f5] midnight:text-[#1b1b2b] midnight:hover:bg-[#c8b9f8]"
      >
        {busy === "candidate" ? <Loader2 className="size-[18px] animate-spin" /> : <Sparkles className="size-[18px]" />}
        Try the demo student account
      </button>
      <p className="text-center text-[13px] text-fg-muted">
        or explore as a{" "}
        {(["recruiter", "employer"] as const).map((a, i) => (
          <span key={a}>
            {i > 0 && " or an "}
            <button
              type="button"
              onClick={() => go(a)}
              disabled={!!busy}
              className={cn("font-semibold text-brand-700 underline-offset-2 hover:underline disabled:opacity-60", busy === a && "animate-pulse")}
            >
              {a}
            </button>
          </span>
        ))}
        . No password needed.
      </p>
    </div>
  );
}
