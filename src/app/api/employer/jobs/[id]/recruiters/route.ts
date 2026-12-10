import type { NextRequest } from "next/server";
import { created, ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { assignmentSchema } from "@/lib/validation/organisations";
import { assignRecruiter, jobAssignments } from "@/server/organisations";

/** Recruiters assigned to a job, and the organisation's recruiters who could be. */
export const GET = route<{ id: string }>(async (_req, ctx) => {
  const user = await requirePermission("job:assign_recruiter");
  return ok(await jobAssignments(user, (await ctx.params).id));
});

export const POST = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const user = await requirePermission("job:assign_recruiter");
  const { recruiterId } = await parseJson(req, assignmentSchema);
  return created(await assignRecruiter(user, (await ctx.params).id, recruiterId));
});
