import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import { requirePermission } from "@/lib/auth/session";
import { masterKindSchema, masterUpdateSchema } from "@/lib/validation/recruitment";
import { updateMasterEntry } from "@/server/master-data";

/** Rename an entry, or switch it on or off. */
export const PATCH = route<{ kind: string; id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("master_data:manage");
  const p = await ctx.params;
  const kind = masterKindSchema.safeParse(p.kind);
  if (!kind.success) throw notFound("List");
  return ok(await updateMasterEntry(user, kind.data, p.id, await parseJson(req, masterUpdateSchema)));
});
