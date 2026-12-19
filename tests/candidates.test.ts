import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { recomputeCompletion } from "@/server/profile";
import { assertHasDownload, downloadCandidate, searchCandidates, viewCandidate } from "@/server/candidates";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

/** A fresh candidate with a distinctive headline, so searches find exactly this person. */
async function candidate(settings: { visibility?: "public" | "employers_only" | "private"; showContactToRecruiters?: boolean } = {}) {
  const { registerUser } = await import("@/server/auth-service");
  const email = uniqueEmail("search");
  await registerUser({ accountType: "candidate", fullName: "Searchable Tester", email, password: "Correct-Horse-42", acceptTerms: true }, {});
  const user = await asUser(email);
  const tag = `Zebrafish${Math.random().toString(36).slice(2, 9)}`;
  await db.candidateProfile.update({ where: { id: user.candidateProfileId! }, data: { headline: `${tag} engineer`, visibility: settings.visibility ?? "public", showContactToRecruiters: settings.showContactToRecruiters ?? false, totalExperienceMonths: 40 } });
  await recomputeCompletion(db, user.candidateProfileId!);
  return { user, id: user.candidateProfileId!, tag };
}

const found = async (viewerEmail: string, tag: string) => (await searchCandidates(await asUser(viewerEmail), { q: tag })).rows.length;

describe("candidate search", () => {
  it("respects visibility: consultancies see public profiles only, nobody sees private ones", async () => {
    const pub = await candidate({ visibility: "public" });
    const emp = await candidate({ visibility: "employers_only" });
    const priv = await candidate({ visibility: "private" });
    expect(await found("employer@demo.talentra.test", pub.tag)).toBe(1);
    expect(await found("employer@demo.talentra.test", emp.tag)).toBe(1);
    expect(await found("employer@demo.talentra.test", priv.tag)).toBe(0);
    expect(await found("consultant@demo.talentra.test", emp.tag)).toBe(0);
    expect(await found("consultant@demo.talentra.test", pub.tag)).toBe(1);
  });

  it("hides a candidate from a company they blocked, and from viewing too", async () => {
    const c = await candidate();
    const employer = await asUser("employer@demo.talentra.test");
    await db.candidateBlock.create({ data: { candidateProfileId: c.id, blockedOrgId: employer.organisationId! } });
    expect(await found("employer@demo.talentra.test", c.tag)).toBe(0);
    await expectApiError(viewCandidate(employer, c.id), "NOT_FOUND");
    expect(await found("recruiter@demo.talentra.test", c.tag)).toBe(0); // same company
  });

  it("filters by experience and is closed to candidates", async () => {
    const c = await candidate();
    const employer = await asUser("employer@demo.talentra.test");
    expect((await searchCandidates(employer, { q: c.tag, minYears: 3, maxYears: 3 })).rows).toHaveLength(1);
    expect((await searchCandidates(employer, { q: c.tag, minYears: 4 })).rows).toHaveLength(0);
    await expectApiError(searchCandidates(c.user, { q: c.tag }), "FORBIDDEN");
  });
});

describe("profile views and downloads", () => {
  it("records each view and shows contact details only when the candidate allows contact", async () => {
    const closed = await candidate({ showContactToRecruiters: false });
    const open = await candidate({ showContactToRecruiters: true });
    const employer = await asUser("employer@demo.talentra.test");
    const a = await viewCandidate(employer, closed.id);
    expect(a.contact).toBeNull();
    expect(a.expectedSalary).toBeNull();
    expect(a.canDownload).toBe(false);
    const b = await viewCandidate(employer, open.id);
    expect(b.contact?.email).toBe(open.user.email);
    expect(b.canDownload).toBe(true);
    expect(await db.profileView.count({ where: { candidateProfileId: closed.id, viewerUserId: employer.id } })).toBe(1);
  });

  it("uses one credit, none for a repeat within 30 days, and tells the candidate once", async () => {
    const c = await candidate({ showContactToRecruiters: true });
    const employer = await asUser("employer@demo.talentra.test");
    await expectApiError(assertHasDownload(employer, c.id), "FORBIDDEN");
    expect((await downloadCandidate(employer, c.id)).creditsConsumed).toBe(1);
    expect((await downloadCandidate(employer, c.id)).creditsConsumed).toBe(0);
    await assertHasDownload(employer, c.id);
    expect(await db.notification.count({ where: { userId: c.user.id, type: "profile.downloaded" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: c.id, action: "candidate.downloaded" } })).toBe(2);
    // Older than 30 days: the next download uses a credit again.
    await db.profileDownload.updateMany({ where: { candidateProfileId: c.id }, data: { createdAt: new Date(Date.now() - 31 * 86_400_000) } });
    expect((await downloadCandidate(employer, c.id)).creditsConsumed).toBe(1);
  });

  it("refuses downloads without the permission or without the candidate's consent to contact", async () => {
    const closed = await candidate({ showContactToRecruiters: false });
    const open = await candidate({ showContactToRecruiters: true });
    await expectApiError(downloadCandidate(await asUser("employer@demo.talentra.test"), closed.id), "FORBIDDEN");
    await expectApiError(downloadCandidate(await asUser("recruiter@demo.talentra.test"), open.id), "FORBIDDEN");
  });
});
