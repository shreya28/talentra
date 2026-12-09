import { execSync } from "node:child_process";
import { selectTestDatabase } from "./test-db";

/**
 * Brings the test database up to the latest migration and seeds it (idempotent), once per run.
 * Non-destructive: tests create their own uniquely named records instead of relying on a reset.
 * To start from scratch, drop and recreate the talentra_test database (see README).
 */
export default function setup() {
  selectTestDatabase();
  const run = (cmd: string) => execSync(cmd, { stdio: "inherit", env: process.env });
  run("npx prisma migrate deploy");
  run("npx tsx prisma/seed.ts");
}
