import { createHash } from "node:crypto";
import { beforeAll, describe, expect, it, vi } from "vitest";

// Fictional OAuth client for tests; set before any module reads the environment.
vi.hoisted(() => {
  process.env.GOOGLE_CLIENT_ID = "test-client.apps.googleusercontent.com";
  process.env.GOOGLE_CLIENT_SECRET = "test-secret-not-real";
});

import { db } from "@/lib/db";
import {
  decodePending, encodePending, exchangeCode, googleStartSchema, safeNextPath, startGoogle, validateIdToken,
  GoogleAuthError, type GoogleClaims, type PendingGoogle,
} from "@/lib/auth/google";
import { completeGoogle, signInMethods, unlinkGoogle } from "@/server/google-auth";
import { registerUser, signIn } from "@/server/auth-service";
import { expectApiError, uniqueEmail } from "./helpers";

const CLIENT_ID = "test-client.apps.googleusercontent.com";
const client = { ip: "127.0.0.1", userAgent: "vitest" };
const PASSWORD = "Correct-Horse-42";
const now = Date.now();

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function idToken(claims: Record<string, unknown>) {
  return `${b64({ alg: "RS256", typ: "JWT" })}.${b64(claims)}.c2lnbmF0dXJl`;
}
const goodClaims = (over: Record<string, unknown> = {}) => ({
  iss: "https://accounts.google.com",
  aud: CLIENT_ID,
  sub: `sub-${Math.random().toString(36).slice(2)}`,
  email: "Someone@Example.test",
  email_verified: true,
  name: "Asha Raman",
  nonce: "nonce-1",
  iat: Math.floor(now / 1000),
  exp: Math.floor(now / 1000) + 3600,
  ...over,
});

const pending = (p: Partial<PendingGoogle> & Pick<PendingGoogle, "intent">): PendingGoogle =>
  ({ state: "s", verifier: "v", nonce: "n", expiresAt: now + 60_000, next: "/app", ...p }) as PendingGoogle;
const signinFlow = pending({ intent: "signin", next: "/app/jobs" });
const registerFlow = (accountType: "candidate" | "employer" = "candidate", organisationName?: string) =>
  pending({ intent: "register", accountType, organisationName } as Partial<PendingGoogle> & { intent: "register" });
const linkFlow = pending({ intent: "link" });
const claimsFor = (email: string): GoogleClaims => ({ sub: `sub-${Math.random().toString(36).slice(2)}`, email, name: "Asha Raman" });

describe("Google flow helpers", () => {
  it("signs the flow cookie and rejects altered, expired or malformed ones", () => {
    const p = pending({ intent: "signin" });
    const raw = encodePending(p);
    expect(decodePending(raw)).toEqual(p);

    const [payload, mac] = raw.split(".");
    const altered = Buffer.from(JSON.stringify({ ...p, intent: "link" })).toString("base64url");
    expect(decodePending(`${altered}.${mac}`)).toBeNull();
    expect(decodePending(`${payload}.${mac.slice(0, -2)}xx`)).toBeNull();
    expect(decodePending(raw, now + 120_000)).toBeNull();
    expect(decodePending("nonsense")).toBeNull();
    expect(decodePending(undefined)).toBeNull();
  });

  it("builds Google's address with PKCE (S256), state and nonce matching the cookie", () => {
    const { url, cookie } = startGoogle({ intent: "signin", next: "https://evil.example/" });
    const u = new URL(url);
    const p = decodePending(cookie)!;
    expect(u.origin + u.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(u.searchParams.get("client_id")).toBe(CLIENT_ID);
    expect(u.searchParams.get("redirect_uri")).toMatch(/\/api\/auth\/google\/callback$/);
    expect(u.searchParams.get("scope")).toBe("openid email profile");
    expect(u.searchParams.get("state")).toBe(p.state);
    expect(u.searchParams.get("nonce")).toBe(p.nonce);
    expect(u.searchParams.get("code_challenge_method")).toBe("S256");
    expect(u.searchParams.get("code_challenge")).toBe(createHash("sha256").update(p.verifier).digest("base64url"));
    expect(p.intent === "signin" && p.next).toBe("/app"); // an outside address is never kept
  });

  it("allows only in-app paths after sign-in", () => {
    expect(safeNextPath("/app/jobs")).toBe("/app/jobs");
    expect(safeNextPath("//evil.example")).toBe("/app");
    expect(safeNextPath("https://evil.example")).toBe("/app");
    expect(safeNextPath(undefined)).toBe("/app");
  });

  it("requires accepted terms, and a company name for employers, to sign up with Google", () => {
    expect(googleStartSchema.safeParse({ intent: "register", accountType: "candidate", acceptTerms: true }).success).toBe(true);
    expect(googleStartSchema.safeParse({ intent: "register", accountType: "candidate", acceptTerms: false }).success).toBe(false);
    expect(googleStartSchema.safeParse({ intent: "register", accountType: "employer", acceptTerms: true }).success).toBe(false);
    expect(googleStartSchema.safeParse({ intent: "register", accountType: "admin", acceptTerms: true }).success).toBe(false);
  });

  it("accepts a valid ID token and checks issuer, audience, expiry, nonce and verified email", () => {
    const exp = { clientId: CLIENT_ID, nonce: "nonce-1" };
    const ok = validateIdToken(idToken(goodClaims()), exp, now);
    expect(ok.email).toBe("someone@example.test");
    expect(ok.name).toBe("Asha Raman");

    const bad = (over: Record<string, unknown>) => () => validateIdToken(idToken(goodClaims(over)), exp, now);
    expect(bad({ iss: "https://evil.example" })).toThrow(GoogleAuthError);
    expect(bad({ aud: "someone-else" })).toThrow(GoogleAuthError);
    expect(bad({ aud: [CLIENT_ID, "other"] })).toThrow(GoogleAuthError); // several audiences need azp
    expect(bad({ exp: Math.floor(now / 1000) - 3600 })).toThrow(GoogleAuthError);
    expect(bad({ nonce: "replayed" })).toThrow(GoogleAuthError);
    expect(bad({ sub: "" })).toThrow(GoogleAuthError);
    try {
      bad({ email_verified: false })();
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as GoogleAuthError).code).toBe("unverified");
    }
    expect(() => validateIdToken("not-a-jwt", exp, now)).toThrow(GoogleAuthError);
  });

  it("exchanges the code with the PKCE verifier and client secret", async () => {
    let sent: URLSearchParams | null = null;
    const fakeFetch = (async (_url: string, init: RequestInit) => {
      sent = init.body as URLSearchParams;
      return new Response(JSON.stringify({ id_token: idToken(goodClaims({ nonce: "n" })) }), { status: 200 });
    }) as unknown as typeof fetch;
    const claims = await exchangeCode("the-code", pending({ intent: "signin" }), fakeFetch);
    expect(claims.email).toBe("someone@example.test");
    expect(sent!.get("code")).toBe("the-code");
    expect(sent!.get("code_verifier")).toBe("v");
    expect(sent!.get("client_secret")).toBe("test-secret-not-real");
    expect(sent!.get("grant_type")).toBe("authorization_code");

    const failing = (async () => new Response("{}", { status: 400 })) as unknown as typeof fetch;
    await expect(exchangeCode("x", pending({ intent: "signin" }), failing)).rejects.toThrow(GoogleAuthError);
  });
});

describe("signing up and in with Google", () => {
  it("creates a candidate with no password, a verified email, consent, the link and a session", async () => {
    const claims = claimsFor(uniqueEmail("g-new"));
    const out = await completeGoogle(claims, registerFlow(), null, undefined, client);
    expect(out.kind).toBe("session");
    expect(out.kind === "session" && out.redirect).toBe("/app?welcome=1");

    const user = await db.userAccount.findUniqueOrThrow({ where: { email: claims.email }, include: { identities: true, consents: true, candidateProfile: true, role: true } });
    expect(user.role.code).toBe("candidate");
    expect(user.passwordHash).toBeNull();
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(user.fullName).toBe("Asha Raman");
    expect(user.identities).toMatchObject([{ provider: "google", subject: claims.sub }]);
    expect(user.consents).toHaveLength(1);
    expect(user.candidateProfile).not.toBeNull();
    const reg = await db.auditLog.findFirstOrThrow({ where: { action: "user.registered", entityId: user.id } });
    expect(reg.metadata).toMatchObject({ method: "google" });
  });

  it("creates an employer with its organisation", async () => {
    const claims = claimsFor(uniqueEmail("g-emp"));
    await completeGoogle(claims, registerFlow("employer", "Google Signup Pvt Ltd"), null, undefined, client);
    const user = await db.userAccount.findUniqueOrThrow({ where: { email: claims.email }, include: { memberships: { include: { organisation: true } } } });
    expect(user.memberships[0]).toMatchObject({ memberRole: "account_admin", organisation: { name: "Google Signup Pvt Ltd" } });
  });

  it("signs a linked Google account back in and goes to the requested page", async () => {
    const claims = claimsFor(uniqueEmail("g-again"));
    await completeGoogle(claims, registerFlow(), null, undefined, client);
    const out = await completeGoogle(claims, signinFlow, null, undefined, client);
    expect(out).toMatchObject({ kind: "session", redirect: "/app/jobs" });
    const identity = await db.userIdentity.findFirstOrThrow({ where: { subject: claims.sub } });
    expect(identity.lastUsedAt).not.toBeNull();
    // Signing up again with the same Google account just signs in.
    expect(await completeGoogle(claims, registerFlow(), null, undefined, client)).toMatchObject({ kind: "session", redirect: "/app" });
    expect(await db.userAccount.count({ where: { email: claims.email } })).toBe(1);
  });

  it("does not create an account from the sign-in button", async () => {
    const claims = claimsFor(uniqueEmail("g-none"));
    expect(await completeGoogle(claims, signinFlow, null, undefined, client)).toEqual({ kind: "error", code: "no_account" });
    expect(await db.userAccount.count({ where: { email: claims.email } })).toBe(0);
  });

  it("never links to an existing account just because the email matches", async () => {
    const email = uniqueEmail("g-taken");
    // e.g. someone registered this email with their own password before its owner arrived
    const existing = await registerUser({ accountType: "candidate", fullName: "Earlier Sign Up", email, password: PASSWORD, acceptTerms: true }, client);
    const claims = claimsFor(email);
    expect(await completeGoogle(claims, signinFlow, null, undefined, client)).toEqual({ kind: "error", code: "email_in_use" });
    expect(await completeGoogle(claims, registerFlow(), null, undefined, client)).toEqual({ kind: "error", code: "email_in_use" });
    expect(await db.userIdentity.count({ where: { userId: existing.id } })).toBe(0);
    expect(await db.session.count({ where: { userId: existing.id } })).toBe(0);
  });

  it("refuses a suspended account", async () => {
    const claims = claimsFor(uniqueEmail("g-susp"));
    await completeGoogle(claims, registerFlow(), null, undefined, client);
    await db.userAccount.update({ where: { email: claims.email }, data: { status: "suspended" } });
    expect(await completeGoogle(claims, signinFlow, null, undefined, client)).toEqual({ kind: "error", code: "inactive" });
  });

  it("rejects password sign-in for an account created with Google, with the usual message", async () => {
    const claims = claimsFor(uniqueEmail("g-nopw"));
    await completeGoogle(claims, registerFlow(), null, undefined, client);
    const err = await expectApiError(signIn({ email: claims.email, password: "Anything-123x" }, undefined, client), "UNAUTHENTICATED");
    expect(err.message).toBe("Email or password is incorrect");
  });
});

describe("linking Google from Settings", () => {
  let owner: { id: string; role: "candidate" };
  let other: { id: string; role: "candidate" };
  beforeAll(async () => {
    const mk = async (tag: string) => {
      const u = await registerUser({ accountType: "candidate", fullName: "Link Tester", email: uniqueEmail(tag), password: PASSWORD, acceptTerms: true }, client);
      return { id: u.id, role: "candidate" as const };
    };
    owner = await mk("link-owner");
    other = await mk("link-other");
  });

  it("links for the signed-in owner, then Google signs them in", async () => {
    const claims = claimsFor(uniqueEmail("gmail-of-owner"));
    expect(await completeGoogle(claims, linkFlow, owner, undefined, client)).toEqual({ kind: "linked" });
    expect(await db.auditLog.count({ where: { action: "identity.linked", actorId: owner.id } })).toBe(1);
    expect(await completeGoogle(claims, signinFlow, null, undefined, client)).toMatchObject({ kind: "session" });
    expect(await signInMethods(owner.id)).toMatchObject({ hasPassword: true, google: { email: claims.email } });

    // The same Google account can't be linked to someone else, and the owner can't add a second one.
    expect(await completeGoogle(claims, linkFlow, other, undefined, client)).toEqual({ kind: "error", code: "linked_elsewhere" });
    expect(await completeGoogle(claimsFor(uniqueEmail("second")), linkFlow, owner, undefined, client)).toEqual({ kind: "error", code: "already_linked" });
    // Linking again with the same account is harmless.
    expect(await completeGoogle(claims, linkFlow, owner, undefined, client)).toEqual({ kind: "linked" });
  });

  it("needs a signed-in user to link", async () => {
    expect(await completeGoogle(claimsFor(uniqueEmail("anon")), linkFlow, null, undefined, client)).toEqual({ kind: "error", code: "signed_out" });
  });

  it("unlinks when a password exists, and refuses when Google is the only way in", async () => {
    await unlinkGoogle(owner, client);
    expect((await signInMethods(owner.id)).google).toBeNull();
    expect(await db.auditLog.count({ where: { action: "identity.unlinked", actorId: owner.id } })).toBe(1);
    await expectApiError(unlinkGoogle(owner, client), "NOT_FOUND");

    const claims = claimsFor(uniqueEmail("g-only"));
    await completeGoogle(claims, registerFlow(), null, undefined, client);
    const googleOnly = await db.userAccount.findUniqueOrThrow({ where: { email: claims.email } });
    await expectApiError(unlinkGoogle({ id: googleOnly.id, role: "candidate" }, client), "CONFLICT");
  });
});
