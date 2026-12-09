import type { NextRequest } from "next/server";
import { ok, parseQuery, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { jobSearchSchema } from "@/lib/validation/jobs";
import { searchPublishedJobs } from "@/server/jobs";

/** Public job board search (published jobs only). */
export const GET = route(async (req: NextRequest) => {
  await requirePermission("job:read_published");
  const filters = parseQuery(req, jobSearchSchema);
  const { items, ...meta } = await searchPublishedJobs(filters);
  return ok(items, meta);
});
