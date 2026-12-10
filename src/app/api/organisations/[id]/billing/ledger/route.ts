import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { walletLedger } from "@/server/billing";

const query = z.object({ page: z.coerce.number().int().min(1).max(100_000).default(1) });

export const GET = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requireUser();
  return ok(await walletLedger(user, (await ctx.params).id, parseQuery(req, query).page));
});
