import type { NextRequest } from "next/server";
import { clientIp, ok, route } from "@/lib/api/handler";
import { requireUser } from "@/lib/auth/session";
import { unlinkGoogle } from "@/server/google-auth";

/** Unlinks the caller's Google account (refused when it is their only way to sign in). */
export const DELETE = route(async (req: NextRequest) => {
  const user = await requireUser();
  await unlinkGoogle({ id: user.id, role: user.role }, { ip: clientIp(req) });
  return ok({ unlinked: true });
});
