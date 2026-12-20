import "server-only";
import { env } from "@/lib/env";
import type { Role } from "@/lib/auth/permissions";

/**
 * One-click demo sign-in. Only these seeded, fictional accounts (reserved .test addresses) can be used,
 * and each must still have the role listed here: an administrator can never be reached this way.
 */
export const DEMO_ACCOUNTS = {
  candidate: { email: "candidate@demo.talentra.test", role: "candidate", label: "candidate" },
  recruiter: { email: "recruiter@demo.talentra.test", role: "recruiter", label: "recruiter" },
  employer: { email: "employer@demo.talentra.test", role: "employer", label: "employer" },
} as const satisfies Record<string, { email: string; role: Role; label: string }>;

export type DemoAccount = keyof typeof DEMO_ACCOUNTS;
export const DEMO_ACCOUNT_KEYS = Object.keys(DEMO_ACCOUNTS) as DemoAccount[];

/** On in development unless turned off; in production only when DEMO_SIGN_IN="on". */
export function demoSignInEnabled(): boolean {
  if (env.DEMO_SIGN_IN) return env.DEMO_SIGN_IN === "on";
  return env.NODE_ENV === "development";
}
