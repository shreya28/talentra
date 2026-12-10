import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { unassignRecruiter } from "@/server/organisations";

export const DELETE = route<{ id: string; recruiterId: string }>(async (_req, ctx) => {
  const user = await requirePermission("job:assign_recruiter");
  const { id, recruiterId } = await ctx.params;
  return ok(await unassignRecruiter(user, id, recruiterId));
});
