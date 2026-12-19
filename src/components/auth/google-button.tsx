"use client";

import { useState } from "react";
import { cn } from "@/lib/utils";
import { api, ApiClientError } from "@/lib/api/client";

/** Messages for the ?google= codes the callback redirects with. */
export const GOOGLE_MESSAGES: Record<string, { tone: "error" | "success"; text: string }> = {
  linked: { tone: "success", text: "Your Google account is linked. You can now sign in with Google." },
  cancelled: { tone: "error", text: "Google sign-in was cancelled." },
  failed: { tone: "error", text: "Google sign-in didn't complete. Please try again." },
  expired: { tone: "error", text: "The Google sign-in expired or was started in another tab. Please try again." },
  unverified: { tone: "error", text: "Your Google account's email address isn't verified, so it can't be used here." },
  not_configured: { tone: "error", text: "Google sign-in isn't set up on this site." },
  no_account: { tone: "error", text: "No Talentra account is linked to that Google account. Create an account with Google, or sign in with your password and link Google in Settings." },
  email_in_use: { tone: "error", text: "An account with that email already exists. Sign in with your password, then link Google from Settings → Security." },
  inactive: { tone: "error", text: "This account is suspended or not active. Contact support." },
  device_limit: { tone: "error", text: "You've reached your device limit. Remove a device from Settings → Security on another device, or ask your account admin." },
  device_revoked: { tone: "error", text: "This device has been signed out by an administrator. Contact support to restore it." },
  signed_out: { tone: "error", text: "Your session ended before Google finished. Sign in and try linking again." },
  linked_elsewhere: { tone: "error", text: "That Google account is already linked to another Talentra account." },
  already_linked: { tone: "error", text: "A Google account is already linked. Unlink it first to use a different one." },
};

export function GoogleNotice({ code }: { code?: string }) {
  const m = code ? GOOGLE_MESSAGES[code] : undefined;
  if (!m) return null;
  return (
    <div
      role={m.tone === "error" ? "alert" : "status"}
      className={cn(
        "rounded-md border px-3 py-2.5 text-[13px]",
        m.tone === "error" ? "border-danger-600/20 bg-danger-50 text-danger-700" : "border-success-600/20 bg-success-50 text-success-700",
      )}
    >
      {m.text}
    </div>
  );
}

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="size-[18px]" aria-hidden>
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

/**
 * Starts "Continue with Google". `payload` is checked first (return null to stop, e.g. when the
 * terms box isn't ticked); the server then answers with Google's address and the browser goes there.
 */
export function GoogleButton({
  label = "Continue with Google",
  payload,
  onError,
  className,
}: {
  label?: string;
  payload: () => Record<string, unknown> | null | Promise<Record<string, unknown> | null>;
  onError: (message: string) => void;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        const body = await payload();
        if (!body) return;
        setBusy(true);
        try {
          const { url } = await api<{ url: string }>("/api/auth/google/start", { method: "POST", body });
          window.location.assign(url);
        } catch (e) {
          setBusy(false);
          onError(e instanceof ApiClientError ? e.message : "Couldn't reach Google. Check your connection and try again.");
        }
      }}
      className={cn(
        "flex h-11 w-full items-center justify-center gap-2.5 rounded-md border border-line-strong bg-surface text-sm font-medium text-fg transition-colors hover:bg-ink-50 disabled:opacity-60",
        className,
      )}
    >
      <GoogleMark />
      {busy ? "Opening Google…" : label}
    </button>
  );
}

export function OrDivider() {
  return (
    <div className="flex items-center gap-3 text-xs text-fg-muted" aria-hidden>
      <span className="h-px flex-1 bg-line" />
      or
      <span className="h-px flex-1 bg-line" />
    </div>
  );
}
