import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { offerCreateSchema } from "@/lib/validation/recruitment";
import { createOffer } from "@/server/offers";

/** Extend a written offer to an interviewed candidate. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("offer:manage");
  rateLimit(`offer:${user.id}`, 30, 60_000);
  const { id } = await ctx.params;
  return created(await createOffer(user, id, await parseJson(req, offerCreateSchema)));
});
