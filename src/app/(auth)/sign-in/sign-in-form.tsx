"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form-controls";
import { api, ApiClientError } from "@/lib/api/client";
import { signInSchema, type SignInInput } from "@/lib/validation/auth";
import { GoogleButton, GoogleNotice, OrDivider } from "@/components/auth/google-button";
import { DemoSignIn } from "./demo-sign-in";

export function SignInForm({ next, google, googleCode, demo = false }: { next: string; google: boolean; googleCode?: string; demo?: boolean }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SignInInput>({ resolver: zodResolver(signInSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api("/api/auth/sign-in", { method: "POST", body: values });
      router.replace(next);
      router.refresh();
    } catch (e) {
      setFormError(e instanceof ApiClientError ? e.message : "Could not sign in. Check your connection and try again.");
    }
  });

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-4">
      {!formError && <GoogleNotice code={googleCode} />}
      {demo && (
        <>
          <DemoSignIn next={next} onError={setFormError} />
          <OrDivider />
        </>
      )}
      {google && (
        <>
          <GoogleButton payload={() => ({ intent: "signin", next })} onError={setFormError} />
          <OrDivider />
        </>
      )}
      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-danger-600/20 bg-danger-50 px-3 py-2.5 text-[13px] text-danger-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {formError}
        </div>
      )}
      <Field label="Work or personal email" htmlFor="email" error={errors.email?.message}>
        <Input id="email" type="email" autoComplete="email" autoFocus={!google && !demo} aria-invalid={!!errors.email} aria-describedby={errors.email ? "email-error" : undefined} {...register("email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message}>
        <Input id="password" type="password" autoComplete="current-password" aria-invalid={!!errors.password} aria-describedby={errors.password ? "password-error" : undefined} {...register("password")} />
      </Field>
      <Button type="submit" size="lg" loading={isSubmitting} className="mt-2">
        Sign in
      </Button>
    </form>
  );
}
