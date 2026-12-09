import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseJson, parseQuery, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

const listQuery = z.object({
  filter: z.enum(["all", "unread"]).default("all"),
  cursor: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export const GET = route(async (req: NextRequest) => {
  const user = await requireUser();
  const q = parseQuery(req, listQuery);
  const rows = await db.notification.findMany({
    where: { userId: user.id, ...(q.filter === "unread" ? { readAt: null } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: q.limit + 1,
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
    select: { id: true, type: true, title: true, body: true, link: true, readAt: true, createdAt: true },
  });
  const hasMore = rows.length > q.limit;
  const items = hasMore ? rows.slice(0, -1) : rows;
  return ok(items, { nextCursor: hasMore ? items.at(-1)!.id : null });
});

const markSchema = z.union([
  z.object({ ids: z.array(z.string().uuid()).min(1).max(100) }),
  z.object({ all: z.literal(true) }),
]);

/** Mark notifications as read. Always scoped to the caller's own notifications. */
export const PATCH = route(async (req: NextRequest) => {
  const user = await requireUser();
  const body = await parseJson(req, markSchema);
  const result = await db.notification.updateMany({
    where: { userId: user.id, readAt: null, ...("ids" in body ? { id: { in: body.ids } } : {}) },
    data: { readAt: new Date() },
  });
  return ok({ updated: result.count });
});
