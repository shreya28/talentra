import type { Metadata } from "next";
import Link from "next/link";
import { getSessionUser } from "@/lib/auth/session";
import { describeInvitation } from "@/server/organisations";
import { AcceptInvitation } from "./accept-invitation";

export const metadata: Metadata = { title: "Invitation", robots: { index: false } };

const ENDED = {
  accepted: "This invitation has already been used.",
  revoked: "This invitation was withdrawn by the organisation.",
  expired: "This invitation has expired.",
  invalid: "This invitation link is not valid.",
} as const;

export default async function InvitationPage({ params }: PageProps<"/invite/[token]">) {
  const { token } = await params;
  const [inv, user] = await Promise.all([describeInvitation(token), getSessionUser()]);

  if (inv.state !== "open") {
    return (
      <>
        <h1 className="text-2xl font-semibold text-fg">Invitation unavailable</h1>
        <p className="mt-2 text-sm text-fg-muted">{ENDED[inv.state]} Ask the organisation for a new one.</p>
        <Link href="/sign-in" className="mt-6 inline-block text-sm font-medium text-brand-700 hover:underline">Go to sign in</Link>
      </>
    );
  }

  return (
    <>
      <h1 className="text-2xl font-semibold text-fg">Join {inv.organisationName}</h1>
      <p className="mt-1.5 text-sm text-fg-muted">
        You have been invited as a {inv.roleLabel.toLowerCase()} for <span className="font-medium text-fg">{inv.email}</span>.
      </p>
      <AcceptInvitation
        token={token}
        email={inv.email!}
        accountExists={inv.accountExists}
        signedInEmail={user?.email ?? null}
      />
    </>
  );
}
