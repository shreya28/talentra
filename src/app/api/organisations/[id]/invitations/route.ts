import type { NextRequest } from "next/server";
import { clientIp, created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requireUser } from "@/lib/auth/session";
import { invitationSchema } from "@/lib/validation/organisations";
import { inviteMember } from "@/server/organisations";

/** Creates an invitation and returns its link once. Email delivery is not configured. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  rateLimit(`invite:${user.id}:${clientIp(req) ?? "?"}`, 30, 60 * 60_000);
  return created(await inviteMember(user, (await ctx.params).id, await parseJson(req, invitationSchema)));
});
