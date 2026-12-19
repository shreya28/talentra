import type { NextRequest } from "next/server";
import { created, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { downloadCandidate } from "@/server/candidates";

/** Record a profile download (one credit, or none for a repeat within 30 days); the candidate is told. */
export const POST = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("candidate:download");
  rateLimit(`download:${user.id}`, 30, 60_000);
  const { id } = await ctx.params;
  return created(await downloadCandidate(user, id));
});
