import type { NextRequest } from "next/server";
import { z } from "zod";
import { ok, parseQuery, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { listOrganisations } from "@/server/organisations";

const query = z.object({
  search: z.string().trim().max(100).optional(),
  type: z.enum(["employer", "client", "consultancy", "institution"]).optional(),
  verification: z.enum(["unverified", "pending", "verified", "rejected"]).optional(),
  page: z.coerce.number().int().min(1).max(10_000).default(1),
});

export const GET = route(async (req: NextRequest) => {
  const user = await requirePermission("organisation:manage_all");
  return ok(await listOrganisations(user, parseQuery(req, query)));
});
