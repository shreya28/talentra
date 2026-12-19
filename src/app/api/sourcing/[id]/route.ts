import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { forbidden } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { sourcingRespondSchema } from "@/lib/validation/recruitment";
import { respondToSourcingRequest } from "@/server/sourcing";

/** Accept, decline or complete a request (consultant), or cancel it (requesting company). */
export const PATCH = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  if (!hasPermission(user.role, "sourcing:respond") && !hasPermission(user.role, "sourcing:request")) throw forbidden();
  const { id } = await ctx.params;
  return ok(await respondToSourcingRequest(user, id, await parseJson(req, sourcingRespondSchema)));
});
