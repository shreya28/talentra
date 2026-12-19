import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import { manageableJobsWhere, notBlockedBy, searchableCandidatesWhere, workableJobsWhere } from "@/lib/auth/policy";
import type { SessionUser } from "@/lib/auth/session";
import { notify } from "./notify";

const isPlatformAdmin = (u: SessionUser) => u.role === "super_admin" || u.role === "admin";
export const MAX_RECIPIENTS = 100;

// ------------------------------------------------------------------------------- sourcing requests

/** Requests the user may see: those they sent or their company's jobs (employers), or those sent to them (consultants). */
export function visibleRequestsWhere(user: SessionUser): Prisma.SourcingRequestWhereInput {
  if (isPlatformAdmin(user)) return {};
  if (user.role === "consultant") return { consultantId: user.id };
  return { jobRequirement: manageableJobsWhere(user) };
}

/** Active consultants, with their consultancy, whom an employer may ask to source. */
export async function consultantOptions() {
  const rows = await db.userAccount.findMany({
    where: { status: "active", deletedAt: null, role: { code: "consultant" }, memberships: { some: { isActive: true } } },
    orderBy: { fullName: "asc" },
    take: 200,
    select: { id: true, fullName: true, memberships: { where: { isActive: true }, take: 1, select: { organisation: { select: { name: true } } } } },
  });
  return rows.map((r) => ({ id: r.id, fullName: r.fullName, consultancy: r.memberships[0]?.organisation.name ?? null }));
}

export async function createSourcingRequest(user: SessionUser, input: { jobId: string; consultantId: string; targetCount: number; message?: string }) {
  if (!hasPermission(user.role, "sourcing:request")) throw forbidden();
  return db.$transaction(async (tx) => {
    const job = await tx.jobRequirement.findFirst({ where: { AND: [{ id: input.jobId }, manageableJobsWhere(user)] }, select: { id: true, title: true, status: true, isOpenToConsultants: true, organisation: { select: { name: true } } } });
    if (!job) throw notFound("Job");
    if (job.status !== "published" || !job.isOpenToConsultants) {
      throw new ApiError("INVALID_TRANSITION", "Publish the job and open it to consultants before asking a consultant to source for it.");
    }
    const consultant = await tx.userAccount.findFirst({ where: { id: input.consultantId, status: "active", deletedAt: null, role: { code: "consultant" } }, select: { id: true } });
    if (!consultant) throw new ApiError("VALIDATION_FAILED", "Choose an active consultant", [{ path: "consultantId", message: "Not an active consultant" }]);
    const existing = await tx.sourcingRequest.findUnique({ where: { jobRequirementId_consultantId: { jobRequirementId: job.id, consultantId: consultant.id } }, select: { id: true, status: true } });
    if (existing && !["declined", "cancelled", "completed"].includes(existing.status)) throw new ApiError("CONFLICT", "This consultant already has an open request for this job.");
    const data = { requestedById: user.id, targetCount: input.targetCount, message: input.message ?? null, status: "pending" as const, respondedAt: null, declineReason: null };
    const req = existing
      ? await tx.sourcingRequest.update({ where: { id: existing.id }, data, select: { id: true } })
      : await tx.sourcingRequest.create({ data: { jobRequirementId: job.id, consultantId: consultant.id, ...data }, select: { id: true } });
    await notify(tx, { userIds: [consultant.id], type: "sourcing.requested", title: `Sourcing request: ${job.title}`, body: `${job.organisation.name} asks for ${input.targetCount} candidates.`, link: "/app/sourcing" });
    await audit({ actor: user, action: "sourcing.requested", entityType: "sourcing_request", entityId: req.id, metadata: { jobId: job.id, consultantId: consultant.id } }, tx);
    return req;
  });
}

type Respond = { action: "accept" } | { action: "decline"; reason: string } | { action: "complete" } | { action: "cancel" };

/** Consultants accept, decline or complete requests sent to them; the requesting company may cancel. */
export async function respondToSourcingRequest(user: SessionUser, requestId: string, input: Respond) {
  return db.$transaction(async (tx) => {
    const req = await tx.sourcingRequest.findFirst({
      where: { AND: [{ id: requestId }, visibleRequestsWhere(user)] },
      select: { id: true, status: true, consultantId: true, requestedById: true, jobRequirement: { select: { title: true } } },
    });
    if (!req) throw notFound("Sourcing request");
    const consultantSide = req.consultantId === user.id;
    let status: "accepted" | "declined" | "completed" | "cancelled";
    if (input.action === "cancel") {
      if (consultantSide) throw forbidden("The company that sent the request can cancel it.");
      if (!["pending", "accepted", "in_progress"].includes(req.status)) throw new ApiError("INVALID_TRANSITION", "This request is already closed.");
      status = "cancelled";
    } else {
      if (!consultantSide) throw forbidden("Only the consultant asked can answer this request.");
      if (input.action === "accept" || input.action === "decline") {
        if (req.status !== "pending") throw new ApiError("INVALID_TRANSITION", "This request has already been answered.");
        status = input.action === "accept" ? "accepted" : "declined";
      } else {
        if (req.status !== "accepted" && req.status !== "in_progress") throw new ApiError("INVALID_TRANSITION", "Only a request you are working on can be completed.");
        status = "completed";
      }
    }
    await tx.sourcingRequest.update({
      where: { id: req.id },
      data: { status, ...(input.action === "accept" || input.action === "decline" ? { respondedAt: new Date() } : {}), ...(input.action === "decline" ? { declineReason: input.reason } : {}) },
    });
    const notifyWho = consultantSide ? req.requestedById : req.consultantId;
    await notify(tx, { userIds: [notifyWho], type: `sourcing.${status}`, title: `Sourcing request ${status}: ${req.jobRequirement.title}`, body: input.action === "decline" ? `Reason: ${input.reason}` : `The request is now ${status.replace("_", " ")}.`, link: consultantSide ? "/app/sourcing" : "/app/sourcing" });
    await audit({ actor: user, action: `sourcing.${status}`, entityType: "sourcing_request", entityId: req.id }, tx);
    return { id: req.id, status };
  });
}

export async function listSourcingRequests(user: SessionUser) {
  return db.sourcingRequest.findMany({
    where: visibleRequestsWhere(user),
    orderBy: { createdAt: "desc" },
    take: 200,
    select: {
      id: true, status: true, targetCount: true, message: true, declineReason: true, createdAt: true, respondedAt: true,
      consultant: { select: { fullName: true } },
      requestedBy: { select: { fullName: true } },
      jobRequirement: { select: { id: true, title: true, organisation: { select: { name: true } }, city: { select: { name: true } } } },
      _count: { select: { shortlist: true } },
    },
  });
}

/**
 * A consultant submits a candidate for a request they accepted. The candidate must allow contact
 * from recruiters (their consent to be represented), must not have blocked the consultancy or the
 * hiring company, and is told about the submission; they can withdraw it.
 */
export async function submitCandidate(user: SessionUser, requestId: string, candidateProfileId: string, note?: string) {
  if (user.role !== "consultant" || !user.organisationId) throw forbidden("Only consultants submit candidates.");
  return db.$transaction(async (tx) => {
    const req = await tx.sourcingRequest.findFirst({
      where: { id: requestId, consultantId: user.id, jobRequirement: workableJobsWhere(user) },
      select: { id: true, status: true, jobRequirement: { select: { id: true, title: true, organisationId: true, organisation: { select: { name: true } } } } },
    });
    if (!req) throw notFound("Sourcing request");
    if (req.status !== "accepted" && req.status !== "in_progress") throw new ApiError("INVALID_TRANSITION", "Accept the request before submitting candidates.");
    const job = req.jobRequirement;
    const candidate = await tx.candidateProfile.findFirst({
      where: { AND: [{ id: candidateProfileId }, searchableCandidatesWhere(user), { showContactToRecruiters: true }, { blocks: { none: { blockedOrgId: job.organisationId } } }] },
      select: { id: true, userId: true },
    });
    if (!candidate) throw new ApiError("VALIDATION_FAILED", "This candidate can't be submitted: their profile isn't open to consultants, or they haven't allowed contact from recruiters.", [{ path: "candidateProfileId", message: "Not available" }]);
    const dup = await tx.application.findUnique({ where: { jobRequirementId_candidateProfileId: { jobRequirementId: job.id, candidateProfileId: candidate.id } }, select: { id: true } });
    if (dup) throw new ApiError("CONFLICT", "This candidate is already in the job's pipeline.");

    const app = await tx.application.create({
      data: { jobRequirementId: job.id, candidateProfileId: candidate.id, source: "consultant", sourcedById: user.id, coverNote: note, history: { create: { toStatus: "applied", actorId: user.id, note: "Submitted by a consultant" } } },
      select: { id: true },
    });
    await tx.shortlistEntry.upsert({
      where: { jobRequirementId_candidateProfileId: { jobRequirementId: job.id, candidateProfileId: candidate.id } },
      update: { sourcingRequestId: req.id },
      create: { jobRequirementId: job.id, candidateProfileId: candidate.id, addedById: user.id, sourcingRequestId: req.id, note },
    });
    if (req.status === "accepted") await tx.sourcingRequest.update({ where: { id: req.id }, data: { status: "in_progress" } });
    await notify(tx, { userIds: [candidate.userId], type: "application.submitted_by_consultant", title: `You were put forward for ${job.title}`, body: `A consultant submitted your profile to ${job.organisation.name}. You can withdraw from Applications.`, link: "/app/applications" });
    const employers = await tx.organisationMember.findMany({ where: { organisationId: job.organisationId, isActive: true, memberRole: { in: ["account_admin", "employer"] } }, select: { userId: true } });
    await notify(tx, { userIds: employers.map((e) => e.userId), type: "application.received", title: `Consultant submission for ${job.title}`, body: "A consultant submitted a candidate.", link: `/app/employer/pipeline?job=${job.id}` });
    await audit({ actor: user, action: "application.consultant_submitted", entityType: "application", entityId: app.id, metadata: { sourcingRequestId: req.id } }, tx);
    return app;
  });
}

// ---------------------------------------------------------------------------------------- outreach

/**
 * Sends an outreach message to candidates. Only candidates who are searchable by the sender, have
 * not blocked them, and allow contact from recruiters receive it; the rest are skipped and counted.
 * Delivery is in the app only: no email or SMS provider is configured. Outreach is not charged:
 * [CONFIRM: outreach credit pricing].
 */
export async function sendOutreach(user: SessionUser, input: { subject: string; body: string; jobId?: string; candidateProfileIds: string[] }) {
  if (!hasPermission(user.role, "outreach:send")) throw forbidden();
  const ids = [...new Set(input.candidateProfileIds)];
  if (ids.length === 0 || ids.length > MAX_RECIPIENTS) throw new ApiError("VALIDATION_FAILED", `Choose between 1 and ${MAX_RECIPIENTS} candidates`, [{ path: "candidateProfileIds", message: "Out of range" }]);
  return db.$transaction(async (tx) => {
    let job: { id: string; title: string; slug: string } | null = null;
    if (input.jobId) {
      job = await tx.jobRequirement.findFirst({ where: { AND: [{ id: input.jobId }, workableJobsWhere(user), { status: "published" }] }, select: { id: true, title: true, slug: true } });
      if (!job) throw new ApiError("VALIDATION_FAILED", "Choose a published job you work on", [{ path: "jobId", message: "Not available" }]);
    }
    const reachable = await tx.candidateProfile.findMany({
      where: { AND: [{ id: { in: ids } }, searchableCandidatesWhere(user), notBlockedBy(user), { showContactToRecruiters: true }] },
      select: { id: true, userId: true },
    });
    if (reachable.length === 0) throw new ApiError("VALIDATION_FAILED", "None of these candidates accept messages from recruiters.", [{ path: "candidateProfileIds", message: "No reachable candidates" }]);
    const batch = await tx.outreachBatch.create({
      data: {
        senderId: user.id, organisationId: user.organisationId, jobRequirementId: job?.id ?? null, subject: input.subject, body: input.body,
        status: "sent", sentAt: new Date(), creditsConsumed: 0,
        recipients: { create: reachable.map((c) => ({ candidateProfileId: c.id, deliveryStatus: "delivered" as const })) },
      },
      select: { id: true },
    });
    await notify(tx, { userIds: reachable.map((c) => c.userId), type: "outreach.message", title: input.subject, body: input.body.slice(0, 500), link: job ? `/app/jobs/${job.slug}` : "/app/notifications" });
    await audit({ actor: user, action: "outreach.sent", entityType: "outreach_batch", entityId: batch.id, metadata: { recipients: reachable.length, skipped: ids.length - reachable.length } }, tx);
    return { id: batch.id, sent: reachable.length, skipped: ids.length - reachable.length };
  });
}

/**
 * Sends a batch an approved agent run queued (AI-07), in the app only, to the recipients who still
 * accept contact. Only the batch's sender (or a platform administrator) may send it.
 */
export async function sendQueuedBatch(user: SessionUser, batchId: string) {
  if (!hasPermission(user.role, "outreach:send")) throw forbidden();
  return db.$transaction(async (tx) => {
    const batch = await tx.outreachBatch.findFirst({
      where: { id: batchId, ...(isPlatformAdmin(user) ? {} : { senderId: user.id }) },
      select: { id: true, status: true, subject: true, body: true, recipients: { select: { id: true, candidateProfileId: true } }, jobRequirement: { select: { slug: true } } },
    });
    if (!batch) throw notFound("Outreach");
    if (batch.status !== "queued" && batch.status !== "draft") throw new ApiError("INVALID_TRANSITION", "This outreach has already been sent.");
    const reachable = await tx.candidateProfile.findMany({
      where: { AND: [{ id: { in: batch.recipients.map((r) => r.candidateProfileId) } }, searchableCandidatesWhere(user), notBlockedBy(user), { showContactToRecruiters: true }] },
      select: { id: true, userId: true },
    });
    const ok = new Set(reachable.map((r) => r.id));
    for (const r of batch.recipients) {
      await tx.outreachRecipient.update({ where: { id: r.id }, data: { deliveryStatus: ok.has(r.candidateProfileId) ? "delivered" : "failed" } });
    }
    if (reachable.length) await notify(tx, { userIds: reachable.map((c) => c.userId), type: "outreach.message", title: batch.subject, body: batch.body.slice(0, 500), link: batch.jobRequirement ? `/app/jobs/${batch.jobRequirement.slug}` : "/app/notifications" });
    await tx.outreachBatch.update({ where: { id: batch.id }, data: { status: reachable.length ? "sent" : "failed", sentAt: new Date() } });
    await audit({ actor: user, action: "outreach.sent", entityType: "outreach_batch", entityId: batch.id, metadata: { recipients: reachable.length, skipped: batch.recipients.length - reachable.length } }, tx);
    return { id: batch.id, sent: reachable.length, skipped: batch.recipients.length - reachable.length };
  });
}

export async function listOutreach(user: SessionUser) {
  return db.outreachBatch.findMany({
    where: isPlatformAdmin(user) ? {} : { senderId: user.id },
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true, subject: true, body: true, status: true, createdAt: true, sentAt: true, creditsConsumed: true,
      jobRequirement: { select: { title: true } },
      _count: { select: { recipients: true } },
      recipients: { where: { deliveryStatus: "delivered" }, select: { id: true } },
    },
  });
}

/** Candidates the user could message or submit: searchable by them, not blocking them, and open to contact. */
export async function reachableCandidates(user: SessionUser, q: string) {
  if (!hasPermission(user.role, "candidate:search")) throw forbidden();
  const term = q.trim().slice(0, 100);
  const rows = await db.candidateProfile.findMany({
    where: {
      AND: [
        searchableCandidatesWhere(user),
        { showContactToRecruiters: true },
        term ? { OR: [{ headline: { contains: term, mode: "insensitive" } }, { user: { fullName: { contains: term, mode: "insensitive" } } }, { skills: { some: { skill: { name: { contains: term, mode: "insensitive" } } } } }] } : {},
      ],
    },
    orderBy: { updatedAt: "desc" },
    take: 25,
    select: { id: true, headline: true, totalExperienceMonths: true, city: { select: { name: true } }, user: { select: { fullName: true } } },
  });
  return rows.map((r) => ({ id: r.id, name: r.user.fullName, headline: r.headline, city: r.city?.name ?? null, experienceMonths: r.totalExperienceMonths }));
}
