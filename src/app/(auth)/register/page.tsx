import type { Metadata } from "next";
import Link from "next/link";
import { RegisterForm } from "./register-form";

export const metadata: Metadata = { title: "Create account" };

export default function RegisterPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">Create your account</h1>
      <p className="mt-1.5 text-sm text-fg-muted">Recruiters, consultants and placement officers are invited by their organisation.</p>
      <RegisterForm />
      <p className="mt-6 text-center text-[13px] text-fg-muted">
        Already have an account?{" "}
        <Link href="/sign-in" className="font-medium text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    </>
  );
}
