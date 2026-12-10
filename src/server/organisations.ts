import "server-only";
import { db, type Tx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission, type Role } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { getManageableJobOrThrow } from "@/lib/auth/policy";
import { newOpaqueToken, sha256 } from "@/lib/auth/tokens";
import { hashPassword } from "@/lib/auth/password";
import type { LocationInput, MemberRole, OrganisationUpdate } from "@/lib/validation/organisations";
import { notify } from "./notify";

/**
 * Organisation management: profile, locations, verification, team (invitations and members) and
 * recruiter assignment. Scope rules:
 * - Platform administrators with organisation:manage_all manage any organisation.
 * - Inside an organisation, only active members with the membership role account_admin manage
 *   it, and only while their platform role carries organisation:manage_own or licence:manage.
 * - Any active member may view their own organisation. Everyone else gets 404, never 403.
 */

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
type OrgType = "employer" | "client" | "consultancy" | "institution";

/** Which membership roles an organisation type can hold, and the platform role each one signs in with. */
const POSITIONS: Record<OrgType, Partial<Record<MemberRole, Role>>> = {
  employer: { account_admin: "employer", employer: "employer", recruiter: "recruiter" },
  client: { account_admin: "employer", employer: "employer", recruiter: "recruiter" },
  consultancy: { account_admin: "consultant", consultant: "consultant" },
  institution: { account_admin: "placement_officer", placement_officer: "placement_officer" },
};

export const MEMBER_ROLE_LABELS: Record<MemberRole, string> = {
  account_admin: "Organisation administrator",
  employer: "Hiring manager",
  recruiter: "Recruiter",
  consultant: "Consultant",
  placement_officer: "Placement officer",
};

export function positionsFor(type: OrgType) {
  return Object.keys(POSITIONS[type]) as MemberRole[];
}

const isPlatformManager = (u: SessionUser) => hasPermission(u.role, "organisation:manage_all");

async function membership(userId: string, organisationId: string) {
  return db.organisationMember.findFirst({ where: { userId, organisationId, isActive: true }, select: { memberRole: true } });
}

/** Whether `user` may change this organisation. Shared by the API and the UI. */
export async function canManageOrganisation(user: SessionUser, organisationId: string) {
  if (isPlatformManager(user)) return true;
  if (!hasPermission(user.role, "organisation:manage_own") && !hasPermission(user.role, "licence:manage")) return false;
  return (await membership(user.id, organisationId))?.memberRole === "account_admin";
}

async function viewableOrgOrThrow(user: SessionUser, organisationId: string) {
  const org = await db.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { id: true, type: true, name: true, verificationStatus: true } });
  if (!org || !(isPlatformManager(user) || (await membership(user.id, organisationId)))) throw notFound("Organisation");
  return org;
}

async function manageableOrgOrThrow(user: SessionUser, organisationId: string) {
  const org = await viewableOrgOrThrow(user, organisationId);
  if (!(await canManageOrganisation(user, organisationId))) {
    await audit({ actor: user, action: "organisation.manage_denied", entityType: "organisation", entityId: organisationId, outcome: "denied" });
    throw forbidden("Only an organisation administrator can change this.");
  }
  return org;
}

// ------------------------------------------------------------------------------------------ reads
export async function getOrganisation(user: SessionUser, organisationId: string) {
  await viewableOrgOrThrow(user, organisationId);
  const canManage = await canManageOrganisation(user, organisationId);
  const org = await db.organisation.findUniqueOrThrow({
    where: { id: organisationId },
    select: {
      id: true, type: true, name: true, slug: true, legalName: true, website: true, description: true, sizeBand: true,
      industryId: true, taxIdentifier: true, registrationNumber: true, verificationStatus: true, verificationNote: true,
      verificationDecidedAt: true, status: true, createdAt: true,
      industry: { select: { name: true } },
      locations: {
        orderBy: [{ isHeadquarters: "desc" }, { label: "asc" }],
        select: { id: true, label: true, addressLine1: true, addressLine2: true, postalCode: true, isHeadquarters: true, cityId: true, city: { select: { name: true, state: { select: { name: true } } } } },
      },
      members: {
        orderBy: [{ isActive: "desc" }, { joinedAt: "asc" }],
        select: {
          id: true, memberRole: true, title: true, isActive: true, joinedAt: true,
          user: { select: { id: true, fullName: true, email: true, status: true, _count: { select: { recruiterAssignments: true } } } },
        },
      },
      _count: { select: { jobs: { where: { deletedAt: null } } } },
    },
  });
  const invitations = canManage
    ? await db.organisationInvitation.findMany({
        where: { organisationId, acceptedAt: null, revokedAt: null },
        orderBy: { createdAt: "desc" },
        select: { id: true, email: true, memberRole: true, title: true, expiresAt: true, createdAt: true, invitedBy: { select: { fullName: true } } },
      })
    : [];
  return {
    ...org,
    // Contact details of colleagues are shown to organisation administrators only (DPDP: minimum necessary).
    members: org.members.map((m) => ({ ...m, user: { ...m.user, email: canManage ? m.user.email : null } })),
    invitations: invitations.map((i) => ({ ...i, expired: i.expiresAt <= new Date() })),
    positions: positionsFor(org.type as OrgType),
    canManage,
  };
}

// ---------------------------------------------------------------------------------------- profile
export async function updateOrganisation(user: SessionUser, organisationId: string, input: OrganisationUpdate) {
  const org = await manageableOrgOrThrow(user, organisationId);
  const current = await db.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { legalName: true, taxIdentifier: true, registrationNumber: true } });
  const identityChanged = (["legalName", "taxIdentifier", "registrationNumber"] as const).some(
    (k) => input[k] !== undefined && input[k] !== current[k],
  );
  // A verified organisation that changes its legal identity goes back for review.
  const reverify = identityChanged && org.verificationStatus === "verified";
  const updated = await db.$transaction(async (tx) => {
    const row = await tx.organisation.update({
      where: { id: organisationId },
      data: { ...input, ...(reverify ? { verificationStatus: "pending", verificationDecidedAt: null, verificationDecidedById: null, verificationNote: null } : {}) },
      select: { id: true, verificationStatus: true },
    });
    await audit({ actor: user, action: "organisation.updated", entityType: "organisation", entityId: organisationId, metadata: { fields: Object.keys(input), reverify } }, tx);
    return row;
  });
  return { ...updated, reverify };
}

export async function requestVerification(user: SessionUser, organisationId: string) {
  const org = await manageableOrgOrThrow(user, organisationId);
  if (org.verificationStatus === "pending" || org.verificationStatus === "verified") {
    throw new ApiError("INVALID_TRANSITION", `Verification is already ${org.verificationStatus}.`);
  }
  const row = await db.organisation.findUniqueOrThrow({ where: { id: organisationId }, select: { legalName: true, taxIdentifier: true, registrationNumber: true } });
  if (!row.legalName || !(row.taxIdentifier || row.registrationNumber)) {
    throw new ApiError("VALIDATION_FAILED", "Add the legal name and a GSTIN or CIN before requesting verification.");
  }
  await db.$transaction(async (tx) => {
    await tx.organisation.update({ where: { id: organisationId }, data: { verificationStatus: "pending", verificationNote: null, verificationDecidedAt: null, verificationDecidedById: null } });
    await audit({ actor: user, action: "organisation.verification_requested", entityType: "organisation", entityId: organisationId }, tx);
  });
  return { verificationStatus: "pending" as const };
}

/** Platform decision. The identifiers are checked by a person against the registry; nothing is verified automatically. */
export async function decideVerification(user: SessionUser, organisationId: string, decision: "verified" | "rejected", note: string) {
  if (!isPlatformManager(user)) throw forbidden();
  const org = await db.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { verificationStatus: true, name: true } });
  if (!org) throw notFound("Organisation");
  if (org.verificationStatus !== "pending") throw new ApiError("INVALID_TRANSITION", "Only a pending verification can be decided.");
  await db.$transaction(async (tx) => {
    await tx.organisation.update({
      where: { id: organisationId },
      data: { verificationStatus: decision, verificationNote: note, verificationDecidedAt: new Date(), verificationDecidedById: user.id },
    });
    const admins = await tx.organisationMember.findMany({ where: { organisationId, isActive: true, memberRole: "account_admin" }, select: { userId: true } });
    await notify(tx, {
      userIds: admins.map((a) => a.userId),
      type: "organisation.verification",
      title: decision === "verified" ? `${org.name} is verified` : `${org.name} was not verified`,
      body: note,
      link: `/app/organisation`,
    });
    await audit({ actor: user, action: `organisation.${decision}`, entityType: "organisation", entityId: organisationId, metadata: { note } }, tx);
  });
  return { verificationStatus: decision };
}

// -------------------------------------------------------------------------------------- locations
export async function saveLocation(user: SessionUser, organisationId: string, input: LocationInput, locationId?: string) {
  await manageableOrgOrThrow(user, organisationId);
  const city = await db.city.findFirst({ where: { id: input.cityId, isActive: true }, select: { id: true } });
  if (!city) throw new ApiError("VALIDATION_FAILED", "Choose a city from the list.");
  return db.$transaction(async (tx) => {
    if (locationId && !(await tx.organisationLocation.findFirst({ where: { id: locationId, organisationId }, select: { id: true } }))) {
      throw notFound("Location");
    }
    if (input.isHeadquarters) {
      await tx.organisationLocation.updateMany({ where: { organisationId, isHeadquarters: true, NOT: locationId ? { id: locationId } : undefined }, data: { isHeadquarters: false } });
    }
    const row = locationId
      ? await tx.organisationLocation.update({ where: { id: locationId }, data: input, select: { id: true } })
      : await tx.organisationLocation.create({ data: { ...input, organisationId }, select: { id: true } });
    await audit({ actor: user, action: locationId ? "organisation.location_updated" : "organisation.location_added", entityType: "organisation_location", entityId: row.id, metadata: { organisationId } }, tx);
    return row;
  });
}

export async function removeLocation(user: SessionUser, organisationId: string, locationId: string) {
  await manageableOrgOrThrow(user, organisationId);
  return db.$transaction(async (tx) => {
    const { count } = await tx.organisationLocation.deleteMany({ where: { id: locationId, organisationId } });
    if (!count) throw notFound("Location");
    await audit({ actor: user, action: "organisation.location_removed", entityType: "organisation_location", entityId: locationId, metadata: { organisationId } }, tx);
    return { id: locationId };
  });
}

// ------------------------------------------------------------------------------------ invitations
export async function inviteMember(user: SessionUser, organisationId: string, input: { email: string; memberRole: MemberRole; title?: string | null }) {
  const org = await manageableOrgOrThrow(user, organisationId);
  if (!POSITIONS[org.type as OrgType][input.memberRole]) {
    throw new ApiError("VALIDATION_FAILED", `A ${org.type} organisation cannot have a ${MEMBER_ROLE_LABELS[input.memberRole].toLowerCase()}.`);
  }
  const existing = await db.organisationMember.findFirst({ where: { organisationId, isActive: true, user: { email: input.email } }, select: { id: true } });
  if (existing) throw new ApiError("CONFLICT", "This person is already a member of the organisation.");

  const token = newOpaqueToken();
  const invitation = await db.$transaction(async (tx) => {
    const open = await tx.organisationInvitation.findFirst({
      where: { organisationId, email: { equals: input.email, mode: "insensitive" }, acceptedAt: null, revokedAt: null },
      select: { id: true, expiresAt: true },
    });
    if (open && open.expiresAt > new Date()) throw new ApiError("CONFLICT", "An invitation to this email is already open. Revoke it to send a new one.");
    if (open) await tx.organisationInvitation.update({ where: { id: open.id }, data: { revokedAt: new Date() } }); // expired: replace it
    const row = await tx.organisationInvitation.create({
      data: { organisationId, email: input.email, memberRole: input.memberRole, title: input.title ?? null, tokenHash: sha256(token), invitedById: user.id, expiresAt: new Date(Date.now() + INVITE_TTL_MS) },
      select: { id: true, email: true, memberRole: true, expiresAt: true },
    });
    // The email address is personal data: the audit keeps the invitation id, not the address.
    await audit({ actor: user, action: "organisation.member_invited", entityType: "organisation_invitation", entityId: row.id, metadata: { organisationId, memberRole: input.memberRole } }, tx);
    return row;
  });
  // The link is returned once. Email delivery is not configured, so the inviter shares it themselves.
  return { ...invitation, path: `/invite/${token}` };
}

export async function revokeInvitation(user: SessionUser, organisationId: string, invitationId: string) {
  await manageableOrgOrThrow(user, organisationId);
  return db.$transaction(async (tx) => {
    const { count } = await tx.organisationInvitation.updateMany({ where: { id: invitationId, organisationId, acceptedAt: null, revokedAt: null }, data: { revokedAt: new Date() } });
    if (!count) throw notFound("Invitation");
    await audit({ actor: user, action: "organisation.invitation_revoked", entityType: "organisation_invitation", entityId: invitationId, metadata: { organisationId } }, tx);
    return { id: invitationId };
  });
}

/** What an invitation link shows before sign-in: no more than the invitee needs to decide. */
export async function describeInvitation(token: string) {
  const inv = await db.organisationInvitation.findUnique({
    where: { tokenHash: sha256(token) },
    select: { email: true, memberRole: true, expiresAt: true, acceptedAt: true, revokedAt: true, organisation: { select: { name: true, type: true, status: true, deletedAt: true } } },
  });
  if (!inv || inv.organisation.deletedAt) return { state: "invalid" as const };
  const state: "open" | "accepted" | "revoked" | "expired" | "invalid" = inv.acceptedAt ? "accepted" : inv.revokedAt ? "revoked" : inv.expiresAt <= new Date() ? "expired" : inv.organisation.status !== "active" ? "invalid" : "open";
  const accountExists = state === "open" && !!(await db.userAccount.findUnique({ where: { email: inv.email }, select: { id: true } }));
  return {
    state,
    organisationName: inv.organisation.name,
    roleLabel: MEMBER_ROLE_LABELS[inv.memberRole as MemberRole],
    email: state === "open" ? inv.email : null,
    accountExists,
  };
}

type AcceptInput = { mode: "new"; fullName: string; password: string; acceptTerms: true } | { mode: "existing" };

/**
 * Accepts an invitation. "new" creates the account for the invited email (no one else's); "existing"
 * joins with the signed-in account, which must own the invited email, hold the matching platform role
 * and belong to no other organisation. Returns the user id (the route creates the session for "new").
 */
export async function acceptInvitation(token: string, input: AcceptInput, signedIn: SessionUser | null, ip: string | null) {
  const passwordHash = input.mode === "new" ? await hashPassword(input.password) : null;
  return db.$transaction(async (tx) => {
    const inv = await tx.organisationInvitation.findUnique({
      where: { tokenHash: sha256(token) },
      select: { id: true, email: true, memberRole: true, title: true, expiresAt: true, acceptedAt: true, revokedAt: true, organisationId: true, organisation: { select: { type: true, status: true, deletedAt: true } } },
    });
    if (!inv || inv.acceptedAt || inv.revokedAt || inv.expiresAt <= new Date() || inv.organisation.deletedAt || inv.organisation.status !== "active") {
      throw new ApiError("NOT_FOUND", "This invitation is no longer valid. Ask for a new one.");
    }
    // Lock the invitation row so two concurrent acceptances cannot both succeed.
    await tx.$queryRaw`SELECT id FROM organisation_invitation WHERE id = ${inv.id}::uuid FOR UPDATE`;
    const roleCode = POSITIONS[inv.organisation.type as OrgType][inv.memberRole as MemberRole];
    if (!roleCode) throw new ApiError("NOT_FOUND", "This invitation is no longer valid. Ask for a new one.");

    let userId: string;
    if (input.mode === "new") {
      if (signedIn) throw forbidden("Sign out before creating a new account.");
      if (await tx.userAccount.findUnique({ where: { email: inv.email }, select: { id: true } })) {
        throw new ApiError("CONFLICT", "An account with this email already exists. Sign in to accept the invitation.");
      }
      const role = await tx.role.findUniqueOrThrow({ where: { code: roleCode } });
      const created = await tx.userAccount.create({ data: { email: inv.email, passwordHash: passwordHash!, fullName: input.fullName, roleId: role.id }, select: { id: true } });
      userId = created.id;
      await tx.consentRecord.create({ data: { userId, purpose: "terms_of_service", policyVersion: "2026-12", granted: true, ipAddress: ip } });
      await tx.notificationPreference.create({ data: { userId } });
      await audit({ actor: { id: userId, role: roleCode }, action: "user.registered", entityType: "user_account", entityId: userId, ip, metadata: { via: "invitation" } }, tx);
    } else {
      if (!signedIn) throw new ApiError("UNAUTHENTICATED", "Sign in to accept the invitation.");
      if (signedIn.email.toLowerCase() !== inv.email.toLowerCase()) throw forbidden("This invitation was sent to a different email address.");
      if (signedIn.role !== roleCode) {
        throw new ApiError("CONFLICT", `This invitation needs a ${MEMBER_ROLE_LABELS[inv.memberRole as MemberRole].toLowerCase()} account, and yours is a different kind. Ask the organisation to invite another email address.`);
      }
      if (await tx.organisationMember.findFirst({ where: { userId: signedIn.id, isActive: true }, select: { id: true } })) {
        throw new ApiError("CONFLICT", "You already belong to an organisation. Leave it before joining another.");
      }
      userId = signedIn.id;
    }

    await tx.organisationMember.upsert({
      where: { organisationId_userId: { organisationId: inv.organisationId, userId } },
      create: { organisationId: inv.organisationId, userId, memberRole: inv.memberRole, title: inv.title },
      update: { memberRole: inv.memberRole, title: inv.title, isActive: true, joinedAt: new Date() },
    });
    await tx.organisationInvitation.update({ where: { id: inv.id }, data: { acceptedAt: new Date(), acceptedUserId: userId } });
    await audit({ actor: { id: userId, role: roleCode }, action: "organisation.invitation_accepted", entityType: "organisation_invitation", entityId: inv.id, ip, metadata: { organisationId: inv.organisationId } }, tx);
    return { userId, organisationId: inv.organisationId };
  });
}

// ---------------------------------------------------------------------------------------- members
async function activeAdminCount(tx: Tx, organisationId: string) {
  return tx.organisationMember.count({ where: { organisationId, isActive: true, memberRole: "account_admin", user: { status: "active", deletedAt: null } } });
}

export async function updateMember(
  user: SessionUser,
  organisationId: string,
  memberId: string,
  input: { memberRole?: MemberRole; title?: string | null; isActive?: boolean },
) {
  const org = await manageableOrgOrThrow(user, organisationId);
  return db.$transaction(async (tx) => {
    // Serialise team changes per organisation so two administrators cannot remove each other at once.
    await tx.$queryRaw`SELECT id FROM organisation WHERE id = ${organisationId}::uuid FOR UPDATE`;
    const member = await tx.organisationMember.findFirst({
      where: { id: memberId, organisationId },
      select: { id: true, userId: true, memberRole: true, isActive: true, user: { select: { role: { select: { code: true } } } } },
    });
    if (!member) throw notFound("Member");
    const changingSelf = member.userId === user.id;
    if (changingSelf && (input.isActive === false || (input.memberRole && input.memberRole !== member.memberRole))) {
      throw new ApiError("BAD_REQUEST", "You can't change your own role or remove yourself. Ask another administrator.");
    }

    let roleCode: Role | undefined;
    if (input.memberRole && input.memberRole !== member.memberRole) {
      roleCode = POSITIONS[org.type as OrgType][input.memberRole];
      if (!roleCode) throw new ApiError("VALIDATION_FAILED", `A ${org.type} organisation cannot have a ${MEMBER_ROLE_LABELS[input.memberRole].toLowerCase()}.`);
    }
    const losesAdmin = member.memberRole === "account_admin" && member.isActive && (input.isActive === false || (input.memberRole && input.memberRole !== "account_admin"));
    if (losesAdmin && (await activeAdminCount(tx, organisationId)) <= 1) {
      throw new ApiError("BAD_REQUEST", "An organisation needs at least one administrator. Make someone else an administrator first.");
    }

    await tx.organisationMember.update({ where: { id: memberId }, data: { memberRole: input.memberRole, title: input.title, isActive: input.isActive } });
    if (roleCode && roleCode !== member.user.role.code) {
      const role = await tx.role.findUniqueOrThrow({ where: { code: roleCode } });
      await tx.userAccount.update({ where: { id: member.userId }, data: { roleId: role.id } });
    }
    let removedAssignments = 0;
    const leavesRecruiting = input.isActive === false || (input.memberRole && input.memberRole !== "recruiter" && member.memberRole === "recruiter");
    if (leavesRecruiting) {
      removedAssignments = (await tx.recruiterAssignment.deleteMany({ where: { recruiterId: member.userId, jobRequirement: { organisationId } } })).count;
    }
    if (input.isActive === false) {
      // Access ends now: sessions are revoked and licence seats in this organisation are released.
      await tx.session.updateMany({ where: { userId: member.userId, revokedAt: null }, data: { revokedAt: new Date() } });
      await tx.licenceSeat.updateMany({ where: { userId: member.userId, releasedAt: null, licence: { organisationId } }, data: { releasedAt: new Date() } });
    }
    await audit({
      actor: user,
      action: input.isActive === false ? "organisation.member_removed" : input.isActive === true && !member.isActive ? "organisation.member_restored" : "organisation.member_updated",
      entityType: "organisation_member",
      entityId: memberId,
      metadata: { organisationId, from: member.memberRole, to: input.memberRole ?? member.memberRole, removedAssignments },
    }, tx);
    return { id: memberId, removedAssignments };
  });
}

// -------------------------------------------------------------------------------- recruiter assignment
export async function jobAssignments(user: SessionUser, jobId: string) {
  if (!hasPermission(user.role, "job:assign_recruiter")) throw forbidden();
  const job = await getManageableJobOrThrow(user, jobId);
  const [assigned, recruiters] = await Promise.all([
    db.recruiterAssignment.findMany({
      where: { jobRequirementId: jobId },
      orderBy: { assignedAt: "asc" },
      select: { recruiterId: true, assignedAt: true, recruiter: { select: { fullName: true } }, assignedBy: { select: { fullName: true } } },
    }),
    db.organisationMember.findMany({
      where: { organisationId: job.organisationId, isActive: true, memberRole: "recruiter", user: { status: "active", deletedAt: null } },
      orderBy: { user: { fullName: "asc" } },
      select: { userId: true, title: true, user: { select: { fullName: true, _count: { select: { recruiterAssignments: true } } } } },
    }),
  ]);
  return {
    jobId,
    title: job.title,
    assigned: assigned.map((a) => ({ recruiterId: a.recruiterId, name: a.recruiter.fullName, assignedAt: a.assignedAt, assignedBy: a.assignedBy.fullName })),
    recruiters: recruiters.map((r) => ({ id: r.userId, name: r.user.fullName, title: r.title, openAssignments: r.user._count.recruiterAssignments })),
  };
}

export async function assignRecruiter(user: SessionUser, jobId: string, recruiterId: string) {
  if (!hasPermission(user.role, "job:assign_recruiter")) throw forbidden();
  const job = await getManageableJobOrThrow(user, jobId);
  const member = await db.organisationMember.findFirst({
    where: { organisationId: job.organisationId, userId: recruiterId, isActive: true, memberRole: "recruiter", user: { status: "active", deletedAt: null } },
    select: { id: true },
  });
  // A recruiter from another organisation is reported as not found, like any out-of-scope record.
  if (!member) throw notFound("Recruiter");
  return db.$transaction(async (tx) => {
    const exists = await tx.recruiterAssignment.findUnique({ where: { jobRequirementId_recruiterId: { jobRequirementId: jobId, recruiterId } }, select: { id: true } });
    if (exists) throw new ApiError("CONFLICT", "This recruiter is already assigned.");
    const row = await tx.recruiterAssignment.create({ data: { jobRequirementId: jobId, recruiterId, assignedById: user.id }, select: { id: true } });
    await notify(tx, { userIds: [recruiterId], type: "job.assigned", title: "New job assigned to you", body: job.title, link: `/app/employer/pipeline?job=${jobId}` });
    await audit({ actor: user, action: "job.recruiter_assigned", entityType: "job_requirement", entityId: jobId, metadata: { recruiterId } }, tx);
    return row;
  });
}

export async function unassignRecruiter(user: SessionUser, jobId: string, recruiterId: string) {
  if (!hasPermission(user.role, "job:assign_recruiter")) throw forbidden();
  await getManageableJobOrThrow(user, jobId);
  return db.$transaction(async (tx) => {
    const { count } = await tx.recruiterAssignment.deleteMany({ where: { jobRequirementId: jobId, recruiterId } });
    if (!count) throw notFound("Assignment");
    await audit({ actor: user, action: "job.recruiter_unassigned", entityType: "job_requirement", entityId: jobId, metadata: { recruiterId } }, tx);
    return { jobId, recruiterId };
  });
}

// ---------------------------------------------------------------------------------- platform list
export async function listOrganisations(
  user: SessionUser,
  q: { search?: string; type?: OrgType; verification?: "unverified" | "pending" | "verified" | "rejected"; page: number },
) {
  if (!isPlatformManager(user)) throw forbidden();
  const where = {
    deletedAt: null,
    ...(q.type ? { type: q.type } : {}),
    ...(q.verification ? { verificationStatus: q.verification } : {}),
    ...(q.search ? { name: { contains: q.search, mode: "insensitive" as const } } : {}),
  };
  const take = 25;
  const [rows, total] = await Promise.all([
    db.organisation.findMany({
      where,
      orderBy: [{ verificationStatus: "asc" }, { name: "asc" }],
      skip: (q.page - 1) * take,
      take,
      select: {
        id: true, name: true, type: true, legalName: true, taxIdentifier: true, registrationNumber: true, verificationStatus: true,
        status: true, createdAt: true,
        _count: { select: { members: { where: { isActive: true } }, jobs: { where: { deletedAt: null } } } },
      },
    }),
    db.organisation.count({ where }),
  ]);
  return { rows, total, page: q.page, pageSize: take };
}
