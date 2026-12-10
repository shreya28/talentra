/** Applies pending migrations to the test database only (TEST_DATABASE_URL). Used before backend tests. */
import { execSync } from "node:child_process";
import { selectTestDatabase } from "../tests/test-db";

selectTestDatabase();
execSync("npx prisma migrate deploy", { stdio: "inherit", env: process.env });
