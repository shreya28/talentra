import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { clientIp, ok, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { setSessionCookies } from "@/lib/auth/session";
import { DEVICE_COOKIE } from "@/lib/auth/tokens";
import { signInSchema } from "@/lib/validation/auth";
import { signIn } from "@/server/auth-service";

export const POST = route(async (req: NextRequest) => {
  const ip = clientIp(req);
  rateLimit(`sign-in:${ip ?? "unknown"}`, 20, 60_000);
  const input = await parseJson(req, signInSchema);
  rateLimit(`sign-in-email:${input.email}`, 10, 15 * 60_000);

  const deviceToken = (await cookies()).get(DEVICE_COOKIE)?.value;
  const { token, deviceToken: dev } = await signIn(input, deviceToken, { ip, userAgent: req.headers.get("user-agent") });
  await setSessionCookies(token, dev);
  return ok({ signedIn: true });
});
