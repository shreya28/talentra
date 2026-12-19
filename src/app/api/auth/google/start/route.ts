import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { clientIp, ok, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { ApiError, forbidden } from "@/lib/api/errors";
import { getSessionUser, requireUser } from "@/lib/auth/session";
import { OAUTH_COOKIE, googleEnabled, googleStartSchema, oauthCookieOptions, startGoogle } from "@/lib/auth/google";

/** Begins "Continue with Google": returns Google's address and sets a signed, short-lived flow cookie. */
export const POST = route(async (req: NextRequest) => {
  if (!googleEnabled()) throw new ApiError("NOT_FOUND", "Google sign-in is not set up on this site");
  rateLimit(`google-start:${clientIp(req) ?? "unknown"}`, 20, 60_000);
  const input = await parseJson(req, googleStartSchema);

  if (input.intent === "link") await requireUser();
  else if (await getSessionUser()) throw forbidden("You are already signed in. Sign out first, or link Google from Settings.");

  const { url, cookie } = startGoogle(input);
  (await cookies()).set(OAUTH_COOKIE, cookie, oauthCookieOptions);
  return ok({ url });
});
