import type { NextRequest } from "next/server";
import { cookies } from "next/headers";
import { clientIp, ok, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { createSession, getSessionUser, setSessionCookies } from "@/lib/auth/session";
import { DEVICE_COOKIE } from "@/lib/auth/tokens";
import { acceptInvitationSchema } from "@/lib/validation/organisations";
import { acceptInvitation } from "@/server/organisations";

/** Accepts an invitation, creating the invited account when it does not exist yet. */
export const POST = route<{ token: string }>(async (req: NextRequest, ctx) => {
  const ip = clientIp(req);
  rateLimit(`invite-accept:${ip ?? "?"}`, 10, 60 * 60_000);
  const input = await parseJson(req, acceptInvitationSchema);
  const result = await acceptInvitation((await ctx.params).token, input, await getSessionUser(), ip);
  if (input.mode === "new") {
    const ua = req.headers.get("user-agent");
    const { token, deviceToken } = await createSession(result.userId, (await cookies()).get(DEVICE_COOKIE)?.value, { ip, userAgent: ua });
    await setSessionCookies(token, deviceToken);
  }
  return ok({ organisationId: result.organisationId });
});
