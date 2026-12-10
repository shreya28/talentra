import type { NextRequest } from "next/server";
import { created, ok, parseJson, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { planCreateSchema } from "@/lib/validation/billing";
import { createPlan, listPlans } from "@/server/billing";

export const GET = route(async () => {
  const user = await requirePermission("billing:manage_all");
  return ok(await listPlans(user));
});

export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("billing:manage_all");
  return created(await createPlan(user, await parseJson(req, planCreateSchema)));
});
