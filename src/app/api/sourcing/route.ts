import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { sourcingCreateSchema } from "@/lib/validation/recruitment";
import { createSourcingRequest } from "@/server/sourcing";

/** Ask a consultant to source candidates for one of the caller's published, consultant-open jobs. */
export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("sourcing:request");
  rateLimit(`sourcing:${user.id}`, 30, 60_000);
  return created(await createSourcingRequest(user, await parseJson(req, sourcingCreateSchema)));
});
