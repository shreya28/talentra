import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { submissionSchema } from "@/lib/validation/recruitment";
import { submitCandidate } from "@/server/sourcing";

/** A consultant submits a consenting candidate for a request they accepted. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("sourcing:respond");
  rateLimit(`submit:${user.id}`, 60, 60_000);
  const { id } = await ctx.params;
  const { candidateProfileId, note } = await parseJson(req, submissionSchema);
  return created(await submitCandidate(user, id, candidateProfileId, note));
});
