import "server-only";
import { db, type Tx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { slugify } from "@/lib/slug";

/** The reference lists administrators maintain. Entries are never deleted, only switched off, so old records keep their meaning. */
export const MASTER_KINDS = {
  skill: { label: "Skills", extra: "category" },
  city: { label: "Cities", extra: "state" },
  qualification: { label: "Qualifications", extra: "level" },
  industry: { label: "Industries", extra: null },
  job_role: { label: "Job roles", extra: "family" },
} as const;
export type MasterKind = keyof typeof MASTER_KINDS;

export type MasterRow = { id: string; name: string; extra: string | null; isActive: boolean };

function check(user: SessionUser) {
  if (!hasPermission(user.role, "master_data:manage")) throw forbidden();
}

export async function listMasterData(user: SessionUser, kind: MasterKind, q?: string, showInactive = true): Promise<{ rows: MasterRow[]; total: number; active: number }> {
  check(user);
  const name = q?.trim() ? { contains: q.trim().slice(0, 100), mode: "insensitive" as const } : undefined;
  const where = { ...(name ? { name } : {}), ...(showInactive ? {} : { isActive: true }) };
  const take = 300;
  const orderBy = [{ isActive: "desc" as const }, { name: "asc" as const }];
  switch (kind) {
    case "skill": {
      const [rows, total, active] = await Promise.all([db.skill.findMany({ where, orderBy, take }), db.skill.count(), db.skill.count({ where: { isActive: true } })]);
      return { rows: rows.map((r) => ({ id: r.id, name: r.name, extra: r.category, isActive: r.isActive })), total, active };
    }
    case "city": {
      const [rows, total, active] = await Promise.all([db.city.findMany({ where, orderBy, take, include: { state: { select: { name: true } } } }), db.city.count(), db.city.count({ where: { isActive: true } })]);
      return { rows: rows.map((r) => ({ id: r.id, name: r.name, extra: r.state.name, isActive: r.isActive })), total, active };
    }
    case "qualification": {
      const [rows, total, active] = await Promise.all([db.qualification.findMany({ where, orderBy, take }), db.qualification.count(), db.qualification.count({ where: { isActive: true } })]);
      return { rows: rows.map((r) => ({ id: r.id, name: r.name, extra: String(r.level), isActive: r.isActive })), total, active };
    }
    case "industry": {
      const [rows, total, active] = await Promise.all([db.industry.findMany({ where, orderBy, take }), db.industry.count(), db.industry.count({ where: { isActive: true } })]);
      return { rows: rows.map((r) => ({ id: r.id, name: r.name, extra: null, isActive: r.isActive })), total, active };
    }
    case "job_role": {
      const [rows, total, active] = await Promise.all([db.jobRole.findMany({ where, orderBy, take }), db.jobRole.count(), db.jobRole.count({ where: { isActive: true } })]);
      return { rows: rows.map((r) => ({ id: r.id, name: r.name, extra: r.family, isActive: r.isActive })), total, active };
    }
  }
}

export async function stateOptions() {
  return db.state.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
}

async function assertUniqueName(tx: Tx, kind: MasterKind, name: string, exceptId?: string, stateId?: string) {
  const where = { name: { equals: name, mode: "insensitive" as const }, ...(exceptId ? { id: { not: exceptId } } : {}) };
  const clash =
    kind === "skill" ? await tx.skill.findFirst({ where, select: { id: true } })
    : kind === "city" ? await tx.city.findFirst({ where: { ...where, ...(stateId ? { stateId } : {}) }, select: { id: true } })
    : kind === "qualification" ? await tx.qualification.findFirst({ where, select: { id: true } })
    : kind === "industry" ? await tx.industry.findFirst({ where, select: { id: true } })
    : await tx.jobRole.findFirst({ where, select: { id: true } });
  if (clash) throw new ApiError("CONFLICT", `“${name}” is already on the list`, [{ path: "name", message: "Already exists" }]);
}

async function assertSlugFree(tx: Tx, kind: MasterKind, slug: string) {
  if (!slug) throw new ApiError("VALIDATION_FAILED", "Use letters or numbers in the name", [{ path: "name", message: "Not valid" }]);
  const taken =
    kind === "skill" ? await tx.skill.findUnique({ where: { slug }, select: { id: true } })
    : kind === "qualification" ? await tx.qualification.findUnique({ where: { slug }, select: { id: true } })
    : kind === "industry" ? await tx.industry.findUnique({ where: { slug }, select: { id: true } })
    : kind === "job_role" ? await tx.jobRole.findUnique({ where: { slug }, select: { id: true } })
    : null;
  if (taken) throw new ApiError("CONFLICT", "A very similar name is already on the list", [{ path: "name", message: "Already exists" }]);
}

export async function createMasterEntry(user: SessionUser, kind: MasterKind, input: { name: string; extra?: string; stateId?: string }) {
  check(user);
  const name = input.name.trim();
  const extra = input.extra?.trim() || null;
  return db.$transaction(async (tx) => {
    let id: string;
    if (kind === "city") {
      if (!input.stateId || !(await tx.state.findUnique({ where: { id: input.stateId }, select: { id: true } }))) throw new ApiError("VALIDATION_FAILED", "Choose a state", [{ path: "stateId", message: "Required" }]);
      await assertUniqueName(tx, kind, name, undefined, input.stateId);
      id = (await tx.city.create({ data: { name, stateId: input.stateId }, select: { id: true } })).id;
    } else {
      await assertUniqueName(tx, kind, name);
      const slug = slugify(name);
      await assertSlugFree(tx, kind, slug);
      if (kind === "skill") id = (await tx.skill.create({ data: { name, slug, category: extra }, select: { id: true } })).id;
      else if (kind === "qualification") {
        const level = extra ? Number(extra) : 0;
        if (!Number.isInteger(level) || level < 0 || level > 100) throw new ApiError("VALIDATION_FAILED", "Level is a whole number from 0 to 100", [{ path: "extra", message: "Not valid" }]);
        id = (await tx.qualification.create({ data: { name, slug, level }, select: { id: true } })).id;
      } else if (kind === "industry") id = (await tx.industry.create({ data: { name, slug }, select: { id: true } })).id;
      else id = (await tx.jobRole.create({ data: { name, slug, family: extra }, select: { id: true } })).id;
    }
    await audit({ actor: user, action: "master_data.created", entityType: kind, entityId: id, metadata: { name } }, tx);
    return { id };
  });
}

/** Renames an entry or switches it on or off. The slug stays, so links and imports keep working. */
export async function updateMasterEntry(user: SessionUser, kind: MasterKind, id: string, input: { name?: string; isActive?: boolean }) {
  check(user);
  const name = input.name?.trim();
  return db.$transaction(async (tx) => {
    const data = { ...(name ? { name } : {}), ...(input.isActive !== undefined ? { isActive: input.isActive } : {}) };
    const found =
      kind === "skill" ? await tx.skill.findUnique({ where: { id }, select: { name: true } })
      : kind === "city" ? await tx.city.findUnique({ where: { id }, select: { name: true, stateId: true } })
      : kind === "qualification" ? await tx.qualification.findUnique({ where: { id }, select: { name: true } })
      : kind === "industry" ? await tx.industry.findUnique({ where: { id }, select: { name: true } })
      : await tx.jobRole.findUnique({ where: { id }, select: { name: true } });
    if (!found) throw notFound("Entry");
    if (name && name.toLowerCase() !== found.name.toLowerCase()) await assertUniqueName(tx, kind, name, id, "stateId" in found ? (found.stateId as string) : undefined);
    if (kind === "skill") await tx.skill.update({ where: { id }, data });
    else if (kind === "city") await tx.city.update({ where: { id }, data });
    else if (kind === "qualification") await tx.qualification.update({ where: { id }, data });
    else if (kind === "industry") await tx.industry.update({ where: { id }, data });
    else await tx.jobRole.update({ where: { id }, data });
    await audit({ actor: user, action: "master_data.updated", entityType: kind, entityId: id, metadata: { from: found.name, ...data } }, tx);
    return { id };
  });
}
