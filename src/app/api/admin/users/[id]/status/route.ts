import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { setUserStatus } from "@/server/users";

const body = z.object({ status: z.enum(["active", "suspended"]), reason: z.string().trim().min(5, "Give a reason (5+ characters)").max(500) });

/** Suspend or reactivate an account. Suspension revokes every session immediately. */
export const PATCH = route<{ id: string }>(async (req: NextRequest, ctx) => {
  const admin = await requirePermission("user:manage");
  const { id } = await ctx.params;
  const { status, reason } = await parseJson(req, body);
  return ok(await setUserStatus(admin, id, status, reason));
});
