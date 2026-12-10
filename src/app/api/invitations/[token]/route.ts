import type { NextRequest } from "next/server";
import { clientIp, ok, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { describeInvitation } from "@/server/organisations";

export const GET = route<{ token: string }>(async (req: NextRequest, ctx) => {
  rateLimit(`invite-view:${clientIp(req) ?? "?"}`, 60, 60 * 60_000);
  return ok(await describeInvitation((await ctx.params).token));
});
