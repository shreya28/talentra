"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { AlertCircle, Briefcase, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input } from "@/components/ui/form-controls";
import { api, ApiClientError } from "@/lib/api/client";
import { registerSchema, type RegisterInput } from "@/lib/validation/auth";
import { cn } from "@/lib/utils";
import { GoogleButton, GoogleNotice, OrDivider } from "@/components/auth/google-button";

const TYPES = [
  { value: "candidate", label: "I'm looking for work", icon: UserRound },
  { value: "employer", label: "I'm hiring", icon: Briefcase },
] as const;

export function RegisterForm({ google, googleCode }: { google: boolean; googleCode?: string }) {
  const router = useRouter();
  const [formError, setFormError] = useState<string | null>(null);
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    trigger,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema) as Resolver<RegisterInput>,
    defaultValues: { accountType: "candidate" },
  });
  const accountType = useWatch({ control, name: "accountType" });

  const onSubmit = handleSubmit(async (values) => {
    setFormError(null);
    try {
      await api("/api/auth/register", { method: "POST", body: values });
      router.replace("/app?welcome=1");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) {
        const fields = e.fieldErrors;
        for (const [k, msg] of Object.entries(fields)) setError(k as keyof RegisterInput, { message: msg });
        if (!Object.keys(fields).length) setFormError(e.message);
      } else setFormError("Could not create your account. Try again.");
    }
  });

  // Google sign-up needs the same choices as the form, minus name, email and password (Google gives those).
  const googlePayload = async () => {
    setFormError(null);
    const fields = ["accountType", "acceptTerms", ...(accountType === "employer" ? (["organisationName"] as const) : [])] as const;
    const fieldsOk = await trigger(fields);
    const v = getValues();
    // The schema's company-name rule only runs once every field is valid, so check it here directly.
    const orgMissing = v.accountType === "employer" && (v.organisationName?.trim().length ?? 0) < 2;
    if (orgMissing) setError("organisationName", { message: "Enter your company name" });
    if (!fieldsOk || orgMissing) return null;
    return { intent: "register", accountType: v.accountType, organisationName: v.organisationName, acceptTerms: v.acceptTerms };
  };

  return (
    <form onSubmit={onSubmit} noValidate className="mt-8 flex flex-col gap-4">
      {!formError && <GoogleNotice code={googleCode} />}
      {formError && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-danger-600/20 bg-danger-50 px-3 py-2.5 text-[13px] text-danger-700">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          {formError}
        </div>
      )}

      <fieldset className="grid grid-cols-2 gap-2">
        <legend className="sr-only">Account type</legend>
        {TYPES.map((t) => (
          <button
            type="button"
            key={t.value}
            aria-pressed={accountType === t.value}
            onClick={() => setValue("accountType", t.value)}
            className={cn(
              "flex flex-col items-start gap-2 rounded-lg border px-3 py-3 text-left text-[13px] font-medium transition-colors",
              accountType === t.value ? "border-brand-500 bg-brand-50/60 text-navy-900 ring-1 ring-brand-500" : "border-line-strong bg-surface text-ink-600 hover:border-ink-300",
            )}
          >
            <t.icon className={cn("size-4", accountType === t.value ? "text-brand-600" : "text-ink-400")} />
            {t.label}
          </button>
        ))}
      </fieldset>

      <Field label="Full name" htmlFor="fullName" error={errors.fullName?.message} required>
        <Input id="fullName" autoComplete="name" aria-invalid={!!errors.fullName} {...register("fullName")} />
      </Field>
      {accountType === "employer" && (
        <Field label="Company name" htmlFor="organisationName" error={errors.organisationName?.message} required>
          <Input id="organisationName" autoComplete="organization" aria-invalid={!!errors.organisationName} {...register("organisationName")} />
        </Field>
      )}
      <Field label="Email" htmlFor="email" error={errors.email?.message} required>
        <Input id="email" type="email" autoComplete="email" aria-invalid={!!errors.email} {...register("email")} />
      </Field>
      <Field label="Password" htmlFor="password" error={errors.password?.message} hint="10+ characters with upper- and lowercase letters and a number." required>
        <Input id="password" type="password" autoComplete="new-password" aria-invalid={!!errors.password} {...register("password")} />
      </Field>
      <label className="flex items-start gap-2.5 text-[13px] text-ink-600">
        <Checkbox className="mt-0.5" {...register("acceptTerms")} />
        <span>
          I agree to the Terms of Service and Privacy Policy, and consent to Talentra processing my data to provide the service.
        </span>
      </label>
      {errors.acceptTerms && <p role="alert" className="-mt-2 text-xs text-danger-600">{errors.acceptTerms.message}</p>}
      <Button type="submit" size="lg" loading={isSubmitting} className="mt-1">
        Create account
      </Button>
      {google && (
        <>
          <OrDivider />
          <GoogleButton label="Sign up with Google" payload={googlePayload} onError={setFormError} />
          <p className="-mt-2 text-center text-xs text-fg-muted">Choose your account type{accountType === "employer" ? ", enter your company name" : ""} and accept the terms first. Google provides your name and email.</p>
        </>
      )}
    </form>
  );
}
