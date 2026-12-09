import type { NextRequest } from "next/server";
import { z } from "zod";
import { created, ok, parseJson, parseQuery, route } from "@/lib/api/handler";
import { requirePermission, requireUser } from "@/lib/auth/session";
import { workableJobsWhere } from "@/lib/auth/policy";
import { db } from "@/lib/db";
import { jobUpsertSchema } from "@/lib/validation/jobs";
import { createJob } from "@/server/employer-jobs";

const listQuery = z.object({
  status: z.enum(["draft", "published", "paused", "closed", "expired"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

/** Jobs the caller can work on — recruiter: assigned & own company; consultant: open to consultants. */
export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const q = parseQuery(req, listQuery);
  const where = { AND: [workableJobsWhere(user), q.status ? { status: q.status } : {}] };
  const [total, items] = await Promise.all([
    db.jobRequirement.count({ where }),
    db.jobRequirement.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (q.page - 1) * q.pageSize,
      take: q.pageSize,
      select: { id: true, slug: true, title: true, status: true, publishedAt: true, expiresAt: true, isOpenToConsultants: true, _count: { select: { applications: true } } },
    }),
  ]);
  return ok(items, { total, page: q.page, pageSize: q.pageSize });
});

export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("job:create");
  const input = await parseJson(req, jobUpsertSchema);
  return created(await createJob(user, input));
});
