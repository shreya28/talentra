import type { Metadata } from "next";
import Link from "next/link";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next } = await searchParams;
  // Only allow same-site relative redirects.
  const safeNext = typeof next === "string" && /^\/(app(\/|$|\?)|invite\/[A-Za-z0-9_-]+$)/.test(next) ? next : "/app";
  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">Welcome back</h1>
      <p className="mt-1.5 text-sm text-fg-muted">Sign in to continue to your workspace.</p>
      <SignInForm next={safeNext} />
      <p className="mt-6 text-center text-[13px] text-fg-muted">
        New to Talentra?{" "}
        <Link href="/register" className="font-medium text-brand-700 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
