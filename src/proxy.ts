import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "@/lib/auth/tokens";

/**
 * Optimistic gate only: redirects visitors without a session cookie away from the app.
 * Real authentication and authorisation happen server-side in every page and API route.
 */
export function proxy(req: NextRequest) {
  const hasSession = Boolean(req.cookies.get(SESSION_COOKIE)?.value);
  const { pathname, search } = req.nextUrl;

  if (pathname.startsWith("/api/v1/")) {
    // Requests forwarded to the AI backend: a browser must never be able to present the
    // service-to-service token, and every request gets a trace id the backend logs.
    const headers = new Headers(req.headers);
    headers.delete("x-internal-token");
    if (!headers.get("x-request-id")) headers.set("x-request-id", crypto.randomUUID().replaceAll("-", ""));
    return NextResponse.next({ request: { headers } });
  }

  if (pathname.startsWith("/app") && !hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/sign-in";
    url.search = `?next=${encodeURIComponent(pathname + search)}`;
    return NextResponse.redirect(url);
  }

  if ((pathname === "/sign-in" || pathname === "/register") && hasSession) {
    const url = req.nextUrl.clone();
    url.pathname = "/app";
    url.search = "";
    return NextResponse.redirect(url);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/app/:path*", "/sign-in", "/register", "/api/v1/:path*"],
};
