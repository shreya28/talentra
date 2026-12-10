import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { adjustmentSchema } from "@/lib/validation/billing";
import { adjustWallet } from "@/server/billing";

/** Administrator adjustment: a new signed ledger entry with a reason. Entries are never edited. */
export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("billing:manage_all");
  return created(await adjustWallet(user, (await ctx.params).id, await parseJson(req, adjustmentSchema)));
});
