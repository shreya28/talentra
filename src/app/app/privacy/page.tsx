import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { PageHeader } from "@/components/shell/page-header";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { PrivacySettings } from "./privacy-settings";
import { BlockList } from "./block-list";

export const metadata: Metadata = { title: "Privacy & blocking" };

export default async function PrivacyPage() {
  const user = await requireUser();
  if (!user.candidateProfileId) redirect("/app");
  const [profile, blocks] = await Promise.all([
    db.candidateProfile.findUniqueOrThrow({ where: { id: user.candidateProfileId }, select: { visibility: true, showContactToRecruiters: true, openToWork: true } }),
    db.candidateBlock.findMany({
      where: { candidateProfileId: user.candidateProfileId },
      orderBy: { createdAt: "desc" },
      select: { id: true, createdAt: true, reason: true, blockedOrg: { select: { name: true } }, blockedUser: { select: { fullName: true, role: { select: { code: true } } } } },
    }),
  ]);
  return (
    <>
      <PageHeader title="Privacy & blocking" description="Decide who can find you and who can never see your profile." />
      <div className="grid gap-6 lg:grid-cols-2">
        <PrivacySettings initial={profile} />
        <BlockList
          blocks={blocks.map((b) => ({
            id: b.id,
            label: b.blockedOrg?.name ?? b.blockedUser?.fullName ?? "Unknown",
            kind: b.blockedOrg ? "Company" : (b.blockedUser?.role.code ?? "user").replace("_", " "),
            createdAt: b.createdAt.toISOString(),
          }))}
        />
      </div>
    </>
  );
}
