import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { clientIp, created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { forbidden } from "@/lib/api/errors";
import { getSessionUser, setSessionCookies, createSession } from "@/lib/auth/session";
import { DEVICE_COOKIE } from "@/lib/auth/tokens";
import { registerSchema } from "@/lib/validation/auth";
import { registerUser } from "@/server/auth-service";

export const POST = route(async (req: NextRequest) => {
  // Self-registration only: a signed-in user (e.g. a recruiter) can never register someone else.
  if (await getSessionUser()) throw forbidden("Sign out before creating a new account. Accounts can only be created by their owner.");

  const ip = clientIp(req);
  rateLimit(`register:${ip ?? "unknown"}`, 5, 60 * 60_000);
  const input = await parseJson(req, registerSchema);

  const user = await registerUser(input, { ip, userAgent: req.headers.get("user-agent") });
  const deviceToken = (await cookies()).get(DEVICE_COOKIE)?.value;
  const { token, deviceToken: dev } = await createSession(user.id, deviceToken, { ip, userAgent: req.headers.get("user-agent") });
  await setSessionCookies(token, dev);
  return created({ id: user.id, role: user.role });
});
