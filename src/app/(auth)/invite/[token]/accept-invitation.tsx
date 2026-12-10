"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/form-controls";
import { api, ApiClientError } from "@/lib/api/client";

export function AcceptInvitation({ token, email, accountExists, signedInEmail }: { token: string; email: string; accountExists: boolean; signedInEmail: string | null }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [f, setF] = useState({ fullName: "", password: "", acceptTerms: false });

  async function accept(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    setFieldErrors({});
    try {
      await api(`/api/invitations/${token}/accept`, { method: "POST", body });
      router.replace("/app/organisation");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) {
        setFieldErrors(e.fieldErrors);
        if (!Object.keys(e.fieldErrors).length) setError(e.message);
      } else setError("Could not accept the invitation. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const alert = error && (
    <div role="alert" className="flex items-start gap-2 rounded-md border border-danger-600/20 bg-danger-50 px-3 py-2.5 text-[13px] text-danger-700">
      <AlertCircle className="mt-0.5 size-4 shrink-0" /> {error}
    </div>
  );

  if (signedInEmail) {
    const matches = signedInEmail.toLowerCase() === email.toLowerCase();
    return (
      <div className="mt-8 flex flex-col gap-4">
        {alert}
        {matches ? (
          <Button size="lg" loading={busy} onClick={() => accept({ mode: "existing" })}>Join with my account</Button>
        ) : (
          <p className="text-sm text-fg-muted">
            You are signed in as {signedInEmail}. This invitation is for {email}: sign out and open the link again.
          </p>
        )}
      </div>
    );
  }

  if (accountExists) {
    return (
      <div className="mt-8 flex flex-col gap-4">
        <p className="text-sm text-fg-muted">An account already exists for this email. Sign in, then open this link again to join.</p>
        <Button size="lg" asChild><Link href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`}>Sign in</Link></Button>
      </div>
    );
  }

  return (
    <form
      noValidate
      className="mt-8 flex flex-col gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        accept({ mode: "new", ...f });
      }}
    >
      {alert}
      <Field label="Email" htmlFor="inv-email"><Input id="inv-email" value={email} readOnly disabled /></Field>
      <Field label="Full name" htmlFor="fullName" error={fieldErrors.fullName} required>
        <Input id="fullName" autoComplete="name" value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} />
      </Field>
      <Field label="Password" htmlFor="password" error={fieldErrors.password} hint="10+ characters with upper- and lowercase letters and a number." required>
        <Input id="password" type="password" autoComplete="new-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} />
      </Field>
      <label className="flex items-start gap-2.5 text-[13px] text-ink-600">
        <Checkbox className="mt-0.5" checked={f.acceptTerms} onChange={(e) => setF({ ...f, acceptTerms: e.target.checked })} />
        <span>I agree to the Terms of Service and Privacy Policy, and consent to Talentra processing my data to provide the service.</span>
      </label>
      {fieldErrors.acceptTerms && <p role="alert" className="-mt-2 text-xs text-danger-600">{fieldErrors.acceptTerms}</p>}
      <Button type="submit" size="lg" loading={busy}>Create account and join</Button>
    </form>
  );
}
