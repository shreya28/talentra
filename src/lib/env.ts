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
  // Optional "Continue with Google" (an OAuth client from Google Cloud). Blank hides the buttons.
  GOOGLE_CLIENT_ID: z.string().optional().transform((v) => v?.trim() || undefined),
  GOOGLE_CLIENT_SECRET: z.string().optional().transform((v) => v?.trim() || undefined),
  // One-click sign-in to the fictional demo accounts. Blank: on in development, off everywhere else.
  DEMO_SIGN_IN: z.enum(["on", "off", ""]).optional().transform((v) => v || undefined),
}).refine((v) => !!v.GOOGLE_CLIENT_ID === !!v.GOOGLE_CLIENT_SECRET, {
  path: ["GOOGLE_CLIENT_SECRET"],
  message: "Set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither",
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  // Report which variables are wrong, never their values.
  const fields = parsed.error.issues.map((i) => i.path.join(".")).join(", ");
  throw new Error(`Invalid environment configuration: ${fields}. See .env.example.`);
}

export const env = parsed.data;
export const isProd = env.NODE_ENV === "production";
