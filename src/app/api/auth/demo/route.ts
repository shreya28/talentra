import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { z } from "zod";
import { clientIp, ok, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { DEMO_ACCOUNT_KEYS, type DemoAccount } from "@/lib/auth/demo";
import { setSessionCookies } from "@/lib/auth/session";
import { DEVICE_COOKIE } from "@/lib/auth/tokens";
import { signInDemo } from "@/server/auth-service";

const schema = z.object({ account: z.enum(DEMO_ACCOUNT_KEYS as [DemoAccount, ...DemoAccount[]]) });

/** "Try the demo account": signs in to a fictional demo account without a password (when switched on). */
export const POST = route(async (req: NextRequest) => {
  const ip = clientIp(req);
  rateLimit(`demo-sign-in:${ip ?? "unknown"}`, 10, 60_000);
  const { account } = await parseJson(req, schema);
  const deviceToken = (await cookies()).get(DEVICE_COOKIE)?.value;
  const { token, deviceToken: dev } = await signInDemo(account, deviceToken, { ip, userAgent: req.headers.get("user-agent") });
  await setSessionCookies(token, dev);
  return ok({ signedIn: true });
});
