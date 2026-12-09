import "dotenv/config";

/** Points the app at TEST_DATABASE_URL and refuses anything that is not clearly a test database. */
export function selectTestDatabase() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error("Set TEST_DATABASE_URL in .env to run the integration tests.");
  const name = new URL(url).pathname.replace(/^\//, "");
  if (!name.endsWith("_test")) throw new Error(`Refusing to run tests against "${name}": the test database name must end in _test.`);
  process.env.DATABASE_URL = url;
  return url;
}
