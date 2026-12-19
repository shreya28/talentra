import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { requirePermission } from "@/lib/auth/session";
import { restrictableOrganisations, restrictableUsers } from "@/server/restrictions";

/** Accounts and organisations that can be restricted, for the picker (?type=user|organisation&q=). */
export const GET = route(async (req: NextRequest) => {
  const user = await requirePermission("restriction:manage");
  const sp = req.nextUrl.searchParams;
  const q = (sp.get("q") ?? "").trim();
  if (q.length < 2) return ok([]);
  if (sp.get("type") === "organisation") return ok((await restrictableOrganisations(q)).map((o) => ({ id: o.id, label: o.name, hint: o.type })));
  return ok((await restrictableUsers(user, q)).map((u) => ({ id: u.id, label: u.fullName, hint: u.email })));
});
