import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { env, isProd } from "@/lib/env";

/**
 * "Continue with Google": OpenID Connect authorisation-code flow with PKCE, a state value and a
 * nonce. No extra library: the ID token comes straight from Google's token endpoint over TLS,
 * authenticated with our client secret, so (per OpenID Connect Core 3.1.3.7) TLS stands in for
 * the signature check; every claim is still validated below.
 */

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);

export const OAUTH_COOKIE = "talentra_oauth";
export const OAUTH_COOKIE_PATH = "/api/auth/google";
const OAUTH_TTL_MS = 10 * 60 * 1000;

export const googleEnabled = () => !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
export const googleRedirectUri = () => new URL("/api/auth/google/callback", env.APP_URL).toString();

/** Only same-site paths inside the app (or an invitation) are allowed after signing in. */
export function safeNextPath(next: unknown): string {
  return typeof next === "string" && /^\/(app(\/|$|\?)|invite\/[A-Za-z0-9_-]+$)/.test(next) ? next : "/app";
}

export const googleStartSchema = z
  .discriminatedUnion("intent", [
    z.object({ intent: z.literal("signin"), next: z.string().max(300).optional() }),
    z.object({
      intent: z.literal("register"),
      accountType: z.enum(["candidate", "employer"]),
      organisationName: z.string().trim().max(200).optional(),
      acceptTerms: z.literal(true, { error: "You must accept the terms to continue" }),
    }),
    z.object({ intent: z.literal("link") }),
  ])
  .superRefine((v, ctx) => {
    if (v.intent === "register" && v.accountType === "employer" && (!v.organisationName || v.organisationName.length < 2)) {
      ctx.addIssue({ code: "custom", path: ["organisationName"], message: "Enter your company name" });
    }
  });
export type GoogleStartInput = z.infer<typeof googleStartSchema>;

/** What the browser carries (signed, HttpOnly) between leaving for Google and coming back. */
export type PendingGoogle = {
  state: string;
  verifier: string;
  nonce: string;
  expiresAt: number;
} & (
  | { intent: "signin"; next: string }
  | { intent: "register"; accountType: "candidate" | "employer"; organisationName?: string }
  | { intent: "link" }
);

const b64url = (b: Buffer) => b.toString("base64url");
const sign = (payload: string) => createHmac("sha256", env.SESSION_SECRET).update(`google-oauth:${payload}`).digest("base64url");

export function encodePending(p: PendingGoogle): string {
  const payload = b64url(Buffer.from(JSON.stringify(p)));
  return `${payload}.${sign(payload)}`;
}

/** Returns the pending flow, or null if the cookie is missing, altered or expired. */
export function decodePending(raw: string | undefined, now = Date.now()): PendingGoogle | null {
  if (!raw) return null;
  const [payload, mac] = raw.split(".");
  if (!payload || !mac) return null;
  const expected = Buffer.from(sign(payload));
  const given = Buffer.from(mac);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const p = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as PendingGoogle;
    return typeof p.expiresAt === "number" && p.expiresAt > now ? p : null;
  } catch {
    return null;
  }
}

export function startGoogle(input: GoogleStartInput): { url: string; cookie: string } {
  const state = b64url(randomBytes(32));
  const nonce = b64url(randomBytes(32));
  const verifier = b64url(randomBytes(48));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const base = { state, nonce, verifier, expiresAt: Date.now() + OAUTH_TTL_MS };
  const pending: PendingGoogle =
    input.intent === "signin"
      ? { ...base, intent: "signin", next: safeNextPath(input.next) }
      : input.intent === "register"
        ? { ...base, intent: "register", accountType: input.accountType, organisationName: input.accountType === "employer" ? input.organisationName : undefined }
        : { ...base, intent: "link" };

  const url = new URL(AUTH_URL);
  url.search = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID!,
    redirect_uri: googleRedirectUri(),
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString();
  return { url: url.toString(), cookie: encodePending(pending) };
}

export const oauthCookieOptions = {
  httpOnly: true,
  secure: isProd,
  sameSite: "lax" as const,
  path: OAUTH_COOKIE_PATH,
  maxAge: OAUTH_TTL_MS / 1000,
};

export type GoogleClaims = { sub: string; email: string; name: string | null };

export class GoogleAuthError extends Error {
  constructor(public readonly code: "failed" | "unverified") {
    super(code);
  }
}

/** Validates an ID token's claims. Throws GoogleAuthError; never returns an unchecked identity. */
export function validateIdToken(idToken: string, expected: { clientId: string; nonce: string }, now = Date.now()): GoogleClaims {
  const parts = idToken.split(".");
  if (parts.length !== 3) throw new GoogleAuthError("failed");
  let c: Record<string, unknown>;
  try {
    c = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    throw new GoogleAuthError("failed");
  }
  const nowS = Math.floor(now / 1000);
  const aud = Array.isArray(c.aud) ? c.aud : [c.aud];
  const ok =
    typeof c.iss === "string" && ISSUERS.has(c.iss) &&
    aud.includes(expected.clientId) &&
    (aud.length === 1 || c.azp === expected.clientId) &&
    typeof c.exp === "number" && c.exp > nowS - 60 &&
    typeof c.iat === "number" && c.iat < nowS + 300 &&
    c.nonce === expected.nonce &&
    typeof c.sub === "string" && c.sub.length > 0 && c.sub.length <= 255 &&
    typeof c.email === "string" && c.email.length <= 254;
  if (!ok) throw new GoogleAuthError("failed");
  if (c.email_verified !== true && c.email_verified !== "true") throw new GoogleAuthError("unverified");
  const name = typeof c.name === "string" ? c.name.trim().slice(0, 150) : "";
  return { sub: c.sub as string, email: (c.email as string).trim().toLowerCase(), name: name.length >= 2 ? name : null };
}

/** Exchanges the authorisation code for an ID token and validates it. */
export async function exchangeCode(code: string, pending: PendingGoogle, fetchImpl: typeof fetch = fetch): Promise<GoogleClaims> {
  let res: Response;
  try {
    res = await fetchImpl(TOKEN_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: env.GOOGLE_CLIENT_ID!,
        client_secret: env.GOOGLE_CLIENT_SECRET!,
        redirect_uri: googleRedirectUri(),
        grant_type: "authorization_code",
        code_verifier: pending.verifier,
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    throw new GoogleAuthError("failed");
  }
  if (!res.ok) throw new GoogleAuthError("failed");
  const body = (await res.json().catch(() => null)) as { id_token?: unknown } | null;
  if (!body || typeof body.id_token !== "string") throw new GoogleAuthError("failed");
  return validateIdToken(body.id_token, { clientId: env.GOOGLE_CLIENT_ID!, nonce: pending.nonce });
}
