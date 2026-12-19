import "server-only";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { notify } from "./notify";
import { setUserStatus } from "./users";

function check(user: SessionUser) {
  if (!hasPermission(user.role, "restriction:manage")) throw forbidden();
}

export async function listRestrictions(user: SessionUser, view: "open" | "lifted") {
  check(user);
  const [rows, open, lifted] = await Promise.all([
    db.accountRestriction.findMany({
      where: { liftedAt: view === "open" ? null : { not: null } },
      orderBy: view === "open" ? { imposedAt: "desc" } : { liftedAt: "desc" },
      take: 200,
      select: {
        id: true, reason: true, imposedAt: true, liftedAt: true,
        targetUser: { select: { id: true, fullName: true, email: true, role: { select: { code: true } } } },
        targetOrganisation: { select: { id: true, name: true, type: true } },
        imposedBy: { select: { fullName: true } },
      },
    }),
    db.accountRestriction.count({ where: { liftedAt: null } }),
    db.accountRestriction.count({ where: { liftedAt: { not: null } } }),
  ]);
  return { rows, open, lifted };
}

/** Organisations an administrator can restrict, for the picker. */
export async function restrictableOrganisations(q: string) {
  return db.organisation.findMany({ where: { deletedAt: null, status: "active", name: { contains: q.slice(0, 100), mode: "insensitive" } }, orderBy: { name: "asc" }, take: 20, select: { id: true, name: true, type: true } });
}

export async function restrictableUsers(actor: SessionUser, q: string) {
  return db.userAccount.findMany({
    where: { deletedAt: null, status: "active", id: { not: actor.id }, ...(actor.role === "super_admin" ? {} : { role: { code: { notIn: ["admin", "super_admin"] } } }), OR: [{ fullName: { contains: q.slice(0, 100), mode: "insensitive" } }, { email: { contains: q.slice(0, 100), mode: "insensitive" } }] },
    orderBy: { fullName: "asc" }, take: 20, select: { id: true, fullName: true, email: true },
  });
}

/**
 * Restricts an organisation: its status becomes suspended, so its jobs leave the job board and stop
 * taking applications. Its members are told. Members' own accounts are not suspended.
 */
async function restrictOrganisation(actor: SessionUser, organisationId: string, reason: string) {
  return db.$transaction(async (tx) => {
    const org = await tx.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { id: true, name: true, status: true } });
    if (!org) throw notFound("Organisation");
    if (org.status === "suspended") throw new ApiError("CONFLICT", `${org.name} is already restricted.`);
    await tx.organisation.update({ where: { id: org.id }, data: { status: "suspended" } });
    const r = await tx.accountRestriction.create({ data: { targetOrganisationId: org.id, reason, imposedById: actor.id }, select: { id: true } });
    const members = await tx.organisationMember.findMany({ where: { organisationId: org.id, isActive: true }, select: { userId: true } });
    await notify(tx, { userIds: members.map((m) => m.userId), type: "organisation.restricted", title: `${org.name} has been restricted`, body: "Its jobs are hidden from the job board until the restriction is lifted. Contact support for details.", link: "/app/organisation" });
    await audit({ actor, action: "organisation.restricted", entityType: "organisation", entityId: org.id, metadata: { reason } }, tx);
    return { id: r.id };
  });
}

export async function imposeRestriction(actor: SessionUser, input: { target: "user" | "organisation"; id: string; reason: string }) {
  check(actor);
  if (input.target === "organisation") return restrictOrganisation(actor, input.id, input.reason);
  // A user restriction is an account suspension: sign-out everywhere, sign-in refused, admins protected.
  const current = await db.userAccount.findFirst({ where: { id: input.id, deletedAt: null }, select: { status: true } });
  if (!current) throw notFound("User");
  if (current.status === "suspended") throw new ApiError("CONFLICT", "This account is already restricted.");
  await setUserStatus(actor, input.id, "suspended", input.reason);
  const r = await db.accountRestriction.findFirstOrThrow({ where: { targetUserId: input.id, liftedAt: null }, orderBy: { imposedAt: "desc" }, select: { id: true } });
  return { id: r.id };
}

export async function liftRestriction(actor: SessionUser, restrictionId: string, note: string) {
  check(actor);
  const r = await db.accountRestriction.findUnique({ where: { id: restrictionId }, select: { id: true, liftedAt: true, targetUserId: true, targetOrganisationId: true } });
  if (!r) throw notFound("Restriction");
  if (r.liftedAt) throw new ApiError("INVALID_TRANSITION", "This restriction was already lifted.");
  if (r.targetUserId) {
    await setUserStatus(actor, r.targetUserId, "active", note);
    return { id: r.id };
  }
  return db.$transaction(async (tx) => {
    const lifted = await tx.accountRestriction.updateMany({ where: { id: r.id, liftedAt: null }, data: { liftedAt: new Date() } });
    if (lifted.count === 0) throw new ApiError("INVALID_TRANSITION", "This restriction was already lifted.");
    const stillOpen = await tx.accountRestriction.count({ where: { targetOrganisationId: r.targetOrganisationId, liftedAt: null } });
    if (stillOpen === 0) await tx.organisation.update({ where: { id: r.targetOrganisationId! }, data: { status: "active" } });
    await audit({ actor, action: "organisation.restriction_lifted", entityType: "organisation", entityId: r.targetOrganisationId!, metadata: { note } }, tx);
    return { id: r.id };
  });
}
