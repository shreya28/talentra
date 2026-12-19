import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { viewCandidate } from "@/server/candidates";
import { listStudents, recommendJob, setOwnInstitution, unlinkStudent } from "@/server/students";
import { publicJobsWhere } from "@/server/jobs";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

async function student() {
  const { registerUser } = await import("@/server/auth-service");
  const email = uniqueEmail("student");
  await registerUser({ accountType: "candidate", fullName: "Student Tester", email, password: "Correct-Horse-42", acceptTerms: true }, {});
  return asUser(email);
}

describe("placement cell", () => {
  it("shows a student to their placement officer only after the student links, and stops when they unlink", async () => {
    const tpo = await asUser("tpo@demo.talentra.test");
    const s = await student();
    const enrol = `ENR${Date.now()}`;
    expect((await listStudents(tpo, { q: enrol })).rows).toHaveLength(0);
    await expectApiError(viewCandidate(tpo, s.candidateProfileId!), "NOT_FOUND");
    await setOwnInstitution(s, { institutionId: tpo.organisationId!, enrolmentNumber: enrol, graduationYear: 2027 });
    const listed = await listStudents(tpo, { q: enrol });
    expect(listed.rows).toHaveLength(1);
    expect(listed.rows[0]).toMatchObject({ graduationYear: 2027, applications: 0, placed: false });
    expect((await viewCandidate(tpo, s.candidateProfileId!)).fullName).toBe("Student Tester");
    expect(await db.notification.count({ where: { userId: tpo.id, type: "placement.student_linked", body: { contains: "Student Tester" } } })).toBeGreaterThanOrEqual(1);
    await setOwnInstitution(s, { institutionId: null });
    expect((await listStudents(tpo, { q: enrol })).rows).toHaveLength(0);
  });

  it("refuses unverified institutions and non-candidates", async () => {
    const s = await student();
    const employer = await asUser("employer@demo.talentra.test");
    await expectApiError(setOwnInstitution(s, { institutionId: employer.organisationId! }), "VALIDATION_FAILED");
    await expectApiError(setOwnInstitution(employer, { institutionId: null }), "FORBIDDEN");
    await expectApiError(listStudents(employer, {}), "FORBIDDEN");
  });

  it("recommends jobs to own students only, and removes a wrongly linked student", async () => {
    const tpo = await asUser("tpo@demo.talentra.test");
    const s = await student();
    await setOwnInstitution(s, { institutionId: tpo.organisationId! });
    const outsider = await student();
    const job = await db.jobRequirement.findFirstOrThrow({ where: publicJobsWhere(), select: { id: true } });
    expect(await recommendJob(tpo, { jobId: job.id, studentIds: [s.candidateProfileId!] })).toEqual({ sent: 1 });
    expect(await db.notification.count({ where: { userId: s.id, type: "placement.job_recommended" } })).toBe(1);
    await expectApiError(recommendJob(tpo, { jobId: job.id, studentIds: [s.candidateProfileId!, outsider.candidateProfileId!] }), "NOT_FOUND");
    await expectApiError(unlinkStudent(tpo, outsider.candidateProfileId!), "NOT_FOUND");
    await unlinkStudent(tpo, s.candidateProfileId!);
    expect((await db.candidateProfile.findUniqueOrThrow({ where: { id: s.candidateProfileId! } })).institutionId).toBeNull();
    expect(await db.notification.count({ where: { userId: s.id, type: "placement.unlinked" } })).toBe(1);
  });

  it("counts placed students from joined applications", async () => {
    const tpo = await asUser("tpo@demo.talentra.test");
    const all = await listStudents(tpo, {});
    const placed = await listStudents(tpo, { placement: "placed" });
    expect(placed.rows.every((r) => r.placed)).toBe(true);
    expect(placed.rows.length).toBe(all.stats.placed);
  });
});
