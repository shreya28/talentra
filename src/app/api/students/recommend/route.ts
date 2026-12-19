import type { NextRequest } from "next/server";
import { ok, parseJson, route } from "@/lib/api/handler";
import { rateLimit } from "@/lib/api/rate-limit";
import { requirePermission } from "@/lib/auth/session";
import { recommendSchema } from "@/lib/validation/recruitment";
import { recommendJob } from "@/server/students";

/** Recommend a published job to some of the institution's students (in the app). */
export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("institution:manage_students");
  rateLimit(`recommend:${user.id}`, 20, 60_000);
  return ok(await recommendJob(user, await parseJson(req, recommendSchema)));
});
