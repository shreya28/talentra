import type { NextRequest } from "next/server";
import { z } from "zod";
import { created, ok, parseJson, parseQuery, route } from "@/lib/api/handler";
import { ApiError, notFound } from "@/lib/api/errors";
import { audit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";

const BLOCKABLE_ROLES = ["employer", "account_admin", "recruiter", "consultant"] as const;

/**
 * Search for organisations or people to block. Returns names only (no emails) and only
 * blockable parties — candidates can't enumerate other candidates.
 */
const searchQuery = z.object({ q: z.string().trim().min(2).max(80) });

export const GET = route(async (req: NextRequest) => {
  await requirePermission("candidate:block");
  const { q } = parseQuery(req, searchQuery);
  const [orgs, people] = await Promise.all([
    db.organisation.findMany({
      where: { name: { contains: q, mode: "insensitive" }, type: { in: ["employer", "client", "consultancy"] }, deletedAt: null },
      take: 6,
      select: { id: true, name: true, type: true },
    }),
    db.userAccount.findMany({
      where: { fullName: { contains: q, mode: "insensitive" }, deletedAt: null, role: { code: { in: [...BLOCKABLE_ROLES] } } },
      take: 6,
      select: { id: true, fullName: true, role: { select: { code: true } }, memberships: { where: { isActive: true }, take: 1, select: { organisation: { select: { name: true } } } } },
    }),
  ]);
  return ok({
    organisations: orgs.map((o) => ({ kind: "organisation" as const, id: o.id, label: o.name, detail: o.type === "consultancy" ? "Consultancy" : "Company" })),
    people: people.map((p) => ({ kind: "user" as const, id: p.id, label: p.fullName, detail: `${p.role.code[0]!.toUpperCase()}${p.role.code.slice(1).replace("_", " ")}${p.memberships[0] ? ` · ${p.memberships[0].organisation.name}` : ""}` })),
  });
});

const blockBody = z.union([
  z.object({ userId: z.string().uuid(), reason: z.string().trim().max(300).optional() }),
  z.object({ organisationId: z.string().uuid(), reason: z.string().trim().max(300).optional() }),
]);

export const POST = route(async (req: NextRequest) => {
  const user = await requirePermission("candidate:block");
  const input = await parseJson(req, blockBody);
  const candidateProfileId = user.candidateProfileId!;

  if ("userId" in input) {
    const target = await db.userAccount.findFirst({ where: { id: input.userId, role: { code: { in: [...BLOCKABLE_ROLES] } } }, select: { id: true } });
    if (!target) throw notFound("User");
  } else {
    const target = await db.organisation.findFirst({ where: { id: input.organisationId, type: { in: ["employer", "client", "consultancy"] } }, select: { id: true } });
    if (!target) throw notFound("Organisation");
  }

  const exists = await db.candidateBlock.findFirst({
    where: { candidateProfileId, ...("userId" in input ? { blockedUserId: input.userId } : { blockedOrgId: input.organisationId }) },
    select: { id: true },
  });
  if (exists) throw new ApiError("CONFLICT", "Already blocked");

  const block = await db.candidateBlock.create({
    data: { candidateProfileId, reason: input.reason, ...("userId" in input ? { blockedUserId: input.userId } : { blockedOrgId: input.organisationId }) },
    select: { id: true },
  });
  await audit({ actor: user, action: "candidate.blocked", entityType: "candidate_block", entityId: block.id, metadata: "userId" in input ? { userId: input.userId } : { organisationId: input.organisationId } });
  return created(block);
});
