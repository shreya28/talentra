import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { outreachSchema } from "@/lib/validation/recruitment";
import { sendOutreach } from "@/server/sourcing";

/** Message candidates who accept contact; delivered in the app. */
export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("outreach:send");
  rateLimit(`outreach:${user.id}`, 10, 60_000);
  return created(await sendOutreach(user, await parseJson(req, outreachSchema)));
});
