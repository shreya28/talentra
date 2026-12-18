import "server-only";
import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().url(),
  SESSION_SECRET: z.string().min(32, "SESSION_SECRET must be at least 32 characters"),
  APP_URL: z.string().url().default("http://localhost:3000"),
  UPLOAD_DIR: z.string().default("./storage/uploads"),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  // Optional read-only login for the hackathon database explorer; blank hides it.
  HACKATHON_DATABASE_URL: z.union([z.literal(""), z.string().url()]).optional().transform((v) => v || undefined),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Report which variables are wrong, never their values.
  const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
  throw new Error(`Invalid environment configuration: ${fields}. See .env.example.`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
