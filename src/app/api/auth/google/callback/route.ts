import { NextResponse, type NextRequest } from "next/server";
import { cookies } from "next/headers";
import { clientIp } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { ApiError } from "@/lib/api/errors";
import { env } from "@/lib/env";
import { getSessionUser, setSessionCookies } from "@/lib/auth/session";
import { DEVICE_COOKIE } from "@/lib/auth/tokens";
import { GoogleAuthError, OAUTH_COOKIE, OAUTH_COOKIE_PATH, decodePending, exchangeCode, googleEnabled, type PendingGoogle } from "@/lib/auth/google";
import { completeGoogle, type GoogleErrorCode } from "@/server/google-auth";

/** Google sends the browser back here. Every outcome ends in a redirect to a page that explains it. */
export async function GET(req: NextRequest) {
  const store = await cookies();
  const pending = decodePending(store.get(OAUTH_COOKIE)?.value);
  store.set(OAUTH_COOKIE, "", { path: OAUTH_COOKIE_PATH, maxAge: 0 }); // one use only

  const to = (path: string) => NextResponse.redirect(new URL(path, env.APP_URL), 303);
  const errorPage = (p: PendingGoogle | null, code: GoogleErrorCode) =>
    to(`${p?.intent === "link" ? "/app/settings" : p?.intent === "register" ? "/register" : "/sign-in"}?google=${code}`);

  if (!googleEnabled()) return errorPage(pending, "not_configured");
  try {
    rateLimit(`google-callback:${clientIp(req) ?? "unknown"}`, 30, 60_000);
  } catch {
    return errorPage(pending, "failed");
  }

  const q = req.nextUrl.searchParams;
  if (!pending || q.get("state") !== pending.state) return errorPage(pending, "expired");
  if (q.get("error")) return errorPage(pending, q.get("error") === "access_denied" ? "cancelled" : "failed");
  const code = q.get("code");
  if (!code) return errorPage(pending, "failed");

  try {
    const claims = await exchangeCode(code, pending);
    const current = await getSessionUser();
    const ip = clientIp(req);
    const outcome = await completeGoogle(
      claims,
      pending,
      current ? { id: current.id, role: current.role } : null,
      store.get(DEVICE_COOKIE)?.value,
      { ip, userAgent: req.headers.get("user-agent") },
    );
    if (outcome.kind === "error") return errorPage(pending, outcome.code);
    if (outcome.kind === "linked") return to("/app/settings?google=linked");
    await setSessionCookies(outcome.token, outcome.deviceToken);
    return to(outcome.redirect);
  } catch (e) {
    if (e instanceof GoogleAuthError) return errorPage(pending, e.code);
    if (!(e instanceof ApiError)) console.error("[google] callback failed:", e instanceof Error ? e.name : "unknown");
    return errorPage(pending, "failed");
  }
}
