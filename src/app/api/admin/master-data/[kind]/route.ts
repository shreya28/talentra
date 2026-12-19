import type { NextRequest } from "next/server";
import { created, parseJson, route } from "@/lib/api/handler";
import { notFound } from "@/lib/api/errors";
import { requirePermission } from "@/lib/auth/session";
import { masterCreateSchema, masterKindSchema } from "@/lib/validation/recruitment";
import { createMasterEntry } from "@/server/master-data";

/** Add an entry to a reference list. */
export const POST = route<{ kind: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("master_data:manage");
  const kind = masterKindSchema.safeParse((await ctx.params).kind);
  if (!kind.success) throw notFound("List");
  return created(await createMasterEntry(user, kind.data, await parseJson(req, masterCreateSchema)));
});
