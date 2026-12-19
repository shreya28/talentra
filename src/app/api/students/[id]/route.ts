import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { unlinkStudent } from "@/server/students";

/** Remove a student wrongly linked to the institution. */
export const DELETE = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requirePermission("institution:manage_students");
  const { id } = await ctx.params;
  return ok(await unlinkStudent(user, id));
});
