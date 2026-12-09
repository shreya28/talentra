/**
 * Writes what the TypeScript access policy (src/lib/auth/policy.ts) allows for a sample of seeded
 * users in the TEST database, so the Python port can be checked against it
 * (backend/tests/test_policy_parity.py). Run through `npm run test:backend`.
 *
 * Output holds ids only (no names, emails or profile data).
 */
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { selectTestDatabase } from "../tests/test-db";

async function main() {
  selectTestDatabase();
  // Bring the test database up to the latest migration before either side reads it.
  execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });
  // Imported after the database URL is switched to the test database.
  const { db } = await import("@/lib/db");
  const policy = await import("@/lib/auth/policy");
  const { ROLE_PERMISSIONS } = await import("@/lib/auth/permissions");
  type SessionUser = import("@/lib/auth/session").SessionUser;

  const users = await db.userAccount.findMany({
    // Seeded demo accounts only: records created by the Vitest suite vary between runs.
    where: { status: "active", deletedAt: null, email: { endsWith: "@demo.talentra.test" } },
    orderBy: { email: "asc" },
    select: {
      id: true,
      email: true,
      fullName: true,
      role: { select: { code: true } },
      candidateProfile: { select: { id: true } },
      memberships: { where: { isActive: true }, select: { organisationId: true }, take: 1, orderBy: { joinedAt: "asc" } },
    },
  });

  // Up to 4 users per role, deterministic by email.
  const perRole = new Map<string, typeof users>();
  for (const u of users) {
    const list = perRole.get(u.role.code) ?? [];
    if (list.length < 4) list.push(u);
    perRole.set(u.role.code, list);
  }

  const ids = (rows: { id: string }[]) => rows.map((r) => r.id).sort();
  const sample = [];
  for (const u of [...perRole.values()].flat()) {
    const user: SessionUser = {
      id: u.id,
      email: u.email,
      fullName: u.fullName,
      role: u.role.code,
      sessionId: "00000000-0000-0000-0000-000000000000",
      organisationId: u.memberships[0]?.organisationId ?? null,
      candidateProfileId: u.candidateProfile?.id ?? null,
    };
    sample.push({
      id: u.id,
      role: user.role,
      organisationId: user.organisationId,
      candidateProfileId: user.candidateProfileId,
      workableJobs: ids(await db.jobRequirement.findMany({ where: policy.workableJobsWhere(user), select: { id: true } })),
      manageableJobs: ids(await db.jobRequirement.findMany({ where: policy.manageableJobsWhere(user), select: { id: true } })),
      workableApplications: ids(await db.application.findMany({ where: policy.workableApplicationsWhere(user), select: { id: true } })),
      searchableCandidates: ids(await db.candidateProfile.findMany({ where: policy.searchableCandidatesWhere(user), select: { id: true } })),
      viewableCandidates: ids(await db.candidateProfile.findMany({ where: policy.viewableCandidatesWhere(user), select: { id: true } })),
    });
  }

  const out = path.resolve(__dirname, "../backend/tests/fixtures/policy_snapshot.json");
  mkdirSync(path.dirname(out), { recursive: true });
  const rolePermissions = Object.fromEntries(Object.entries(ROLE_PERMISSIONS).map(([r, p]) => [r, [...p].sort()]));
  writeFileSync(out, JSON.stringify({ generatedAt: new Date().toISOString(), rolePermissions, users: sample }, null, 1));
  console.log(`policy snapshot: ${sample.length} users across ${perRole.size} roles -> ${path.relative(process.cwd(), out)}`);
  await db.$disconnect();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
