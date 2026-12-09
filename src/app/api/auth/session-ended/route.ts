import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth/session";
import { SESSION_COOKIE } from "@/lib/auth/tokens";

/**
 * Landing point when a page finds the session cookie no longer valid (expired, revoked or deleted).
 * The proxy only checks that the cookie exists, so a dead cookie must be removed here or
 * /sign-in and /app would redirect to each other forever. The cookie is cleared only when the
 * session really is invalid, so linking here cannot sign out a live session.
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (user) return NextResponse.redirect(new URL("/app", req.url));

  const res = NextResponse.redirect(new URL("/sign-in", req.url));
  res.cookies.delete(SESSION_COOKIE);
  return res;
}
