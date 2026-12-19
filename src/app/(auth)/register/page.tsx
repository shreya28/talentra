import type { Metadata } from "next";
import Link from "next/link";
import { googleEnabled } from "@/lib/auth/google";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage({ searchParams }: PageProps<"/register">) {
  const { google } = await searchParams;
  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">Create your account</h1>
      <p className="mt-1.5 text-sm text-fg-muted">Recruiters, consultants and placement officers are invited by their organisation.</p>
      <RegisterForm google={googleEnabled()} googleCode={typeof google === "string" ? google : undefined} />
      <p className="mt-6 text-center text-[13px] text-fg-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
