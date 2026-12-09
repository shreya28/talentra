import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { assertCanViewCandidate, getWorkableJobOrThrow, searchableCandidatesWhere, workableApplicationsWhere, workableJobsWhere } from "@/lib/auth/policy";
import { asUser, expectApiError } from "./helpers";

describe("recruiter scoping", () => {
  it("only sees jobs in their own company that are assigned to them", async () => {
    const rec = await asUser("recruiter@demo.talentra.test");
    const jobs = await db.jobRequirement.findMany({ where: workableJobsWhere(rec), select: { organisationId: true, assignments: { select: { recruiterId: true } } } });
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) {
      expect(j.organisationId).toBe(rec.organisationId);
      expect(j.assignments.map((a) => a.recruiterId)).toContain(rec.id);
    }
  });

  it("gets 404 for an unassigned job in their own company, and the attempt is audited", async () => {
    const rec = await asUser("recruiter@demo.talentra.test");
    const other = await db.jobRequirement.findFirstOrThrow({ where: { organisationId: rec.organisationId!, assignments: { none: { recruiterId: rec.id } } } });
    const before = await db.auditLog.count({ where: { actorId: rec.id, outcome: "denied" } });
    await expectApiError(getWorkableJobOrThrow(rec, other.id), "NOT_FOUND");
    expect(await db.auditLog.count({ where: { actorId: rec.id, outcome: "denied" } })).toBe(before + 1);
  });

  it("cannot reach another company's job", async () => {
    const rec = await asUser("recruiter@demo.talentra.test");
    const foreign = await db.jobRequirement.findFirstOrThrow({ where: { organisationId: { not: rec.organisationId! } } });
    await expectApiError(getWorkableJobOrThrow(rec, foreign.id), "NOT_FOUND");
  });
});

describe("consultant scoping", () => {
  it("only sees published or paused jobs that are open to consultants", async () => {
    const c = await asUser("consultant@demo.talentra.test");
    const jobs = await db.jobRequirement.findMany({ where: workableJobsWhere(c), select: { isOpenToConsultants: true, status: true } });
    expect(jobs.length).toBeGreaterThan(0);
    for (const j of jobs) {
      expect(j.isOpenToConsultants).toBe(true);
      expect(["published", "paused"]).toContain(j.status);
    }
  });

  it("is refused a job that is not open to consultants", async () => {
    const c = await asUser("consultant@demo.talentra.test");
    const closed = await db.jobRequirement.findFirstOrThrow({ where: { isOpenToConsultants: false } });
    await expectApiError(getWorkableJobOrThrow(c, closed.id), "NOT_FOUND");
  });

  it("cannot find candidates whose visibility is employers only", async () => {
    const c = await asUser("consultant@demo.talentra.test");
    const employer = await asUser("employer@demo.talentra.test");
    const profile = await db.candidateProfile.findFirstOrThrow({ where: { visibility: "employers_only", blocks: { none: {} } }, select: { id: true } });
    const visibleTo = (u: Awaited<ReturnType<typeof asUser>>) =>
      db.candidateProfile.count({ where: { AND: [{ id: profile.id }, searchableCandidatesWhere(u)] } });
    expect(await visibleTo(c)).toBe(0);
    expect(await visibleTo(employer)).toBe(1);
  });

  it("sees only applications its own consultancy submitted, never direct applicants", async () => {
    const c = await asUser("consultant@demo.talentra.test");
    const colleague = await asUser("consultant2@demo.talentra.test");
    expect(colleague.organisationId).toBe(c.organisationId);
    const job = await db.jobRequirement.findFirstOrThrow({ where: workableJobsWhere(c), select: { id: true, organisationId: true } });
    const [direct, sourced] = await db.candidateProfile.findMany({
      where: { applications: { none: { jobRequirementId: job.id } }, blocks: { none: {} } },
      take: 2,
      select: { id: true },
    });
    const created = await Promise.all([
      db.application.create({ data: { jobRequirementId: job.id, candidateProfileId: direct!.id, source: "direct" } }),
      db.application.create({ data: { jobRequirementId: job.id, candidateProfileId: sourced!.id, source: "consultant", sourcedById: colleague.id } }),
    ]);
    try {
      const ids = created.map((a) => a.id);
      const visible = async (u: Awaited<ReturnType<typeof asUser>>) =>
        (await db.application.findMany({ where: { AND: [{ id: { in: ids } }, workableApplicationsWhere(u)] }, select: { id: true } })).map((a) => a.id);
      // A colleague in the same consultancy submitted it, so the consultant sees it; the direct applicant stays hidden.
      expect(await visible(c)).toEqual([created[1].id]);
      // The employer that owns the job sees both.
      const employer = await db.userAccount.findFirstOrThrow({ where: { role: { code: "employer" }, memberships: { some: { organisationId: job.organisationId } } }, select: { email: true } });
      expect((await visible(await asUser(employer.email))).sort()).toEqual([...ids].sort());
    } finally {
      await db.application.deleteMany({ where: { id: { in: created.map((a) => a.id) } } });
    }
  });

  it("candidates have no workable jobs", async () => {
    const cand = await asUser("candidate@demo.talentra.test");
    expect(await db.jobRequirement.count({ where: workableJobsWhere(cand) })).toBe(0);
  });
});

describe("candidate blocking", () => {
  it("hides the candidate from a blocked recruiter's search and profile view", async () => {
    const cand = await asUser("candidate@demo.talentra.test");
    const block = await db.candidateBlock.findFirstOrThrow({
      where: { candidateProfileId: cand.candidateProfileId!, blockedUserId: { not: null } },
      select: { blockedUserId: true },
    });
    const blockedUser = await db.userAccount.findUniqueOrThrow({ where: { id: block.blockedUserId! }, select: { email: true } });
    const blocked = await asUser(blockedUser.email);

    const visible = await db.candidateProfile.count({ where: { AND: [{ id: cand.candidateProfileId! }, searchableCandidatesWhere(blocked)] } });
    expect(visible).toBe(0);
    await expectApiError(assertCanViewCandidate(blocked, cand.candidateProfileId!), "NOT_FOUND");
    expect(await db.auditLog.count({ where: { actorId: blocked.id, action: "candidate.view_blocked" } })).toBeGreaterThan(0);
  });

  it("an organisation-level block covers every member of that organisation", async () => {
    const cand = await asUser("candidate@demo.talentra.test");
    const rec = await asUser("recruiter2-1@demo.talentra.test");
    const block = await db.candidateBlock.create({ data: { candidateProfileId: cand.candidateProfileId!, blockedOrgId: rec.organisationId! } });
    try {
      await expectApiError(assertCanViewCandidate(rec, cand.candidateProfileId!), "NOT_FOUND");
    } finally {
      await db.candidateBlock.delete({ where: { id: block.id } });
    }
  });

  it("the candidate can always view their own profile", async () => {
    const cand = await asUser("candidate@demo.talentra.test");
    await expect(assertCanViewCandidate(cand, cand.candidateProfileId!)).resolves.toBeUndefined();
  });
});
