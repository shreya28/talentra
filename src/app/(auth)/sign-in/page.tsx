import type { Metadata } from "next";
import Link from "next/link";
import { googleEnabled, safeNextPath } from "@/lib/auth/google";
import { demoSignInEnabled } from "@/lib/auth/demo";
import { SignInForm } from "./sign-in-form";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { next, google } = await searchParams;
  const safeNext = safeNextPath(next); // only same-site paths inside the app
  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">Welcome back</h1>
      <p className="mt-1.5 text-sm text-fg-muted">Sign in to continue to your workspace.</p>
      <SignInForm next={safeNext} google={googleEnabled()} googleCode={typeof google === "string" ? google : undefined} demo={demoSignInEnabled()} />
      <p className="mt-6 text-center text-[13px] text-fg-muted">
        New to Talentra?{" "}
        <Link href="/register" className="font-medium text-brand-700 hover:underline">
          Create an account
        </Link>
      </p>
    </>
  );
}
