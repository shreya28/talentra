import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { reachableCandidates } from "@/server/sourcing";

/** Candidates the caller may contact, for the outreach and submission pickers. */
export const GET = route(async (req: NextRequest) => {
  const user = await requirePermission("candidate:search");
  const { q } = parseQuery(req, z.object({ q: z.string().max(100).default("") }));
  return ok(await reachableCandidates(user, q));
});
