import "server-only";
import type { ApplicationStatus } from "@/generated/prisma/enums";
import { db, type Tx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import { workableApplicationsWhere } from "@/lib/auth/policy";
import type { SessionUser } from "@/lib/auth/session";
import { CANDIDATE_TRANSITIONS, STATUS_LABEL, canTransition } from "@/lib/applications/status";
import type { ApplyInput } from "@/lib/validation/jobs";
import { publicJobsWhere } from "./jobs";
import { notify } from "./notify";

export async function applyToJob(user: SessionUser, jobId: string, input: ApplyInput) {
  if (user.role !== "candidate" || !user.candidateProfileId) throw forbidden("Only candidates can apply to jobs.");
  const candidateProfileId = user.candidateProfileId;

  return db.$transaction(async (tx) => {
    const job = await tx.jobRequirement.findFirst({
      where: { AND: [{ id: jobId }, publicJobsWhere()] },
      select: { id: true, title: true, organisationId: true, questions: { select: { id: true, isRequired: true, type: true, options: true } }, assignments: { select: { recruiterId: true } } },
    });
    if (!job) throw notFound("Job");

    const existing = await tx.application.findUnique({ where: { jobRequirementId_candidateProfileId: { jobRequirementId: jobId, candidateProfileId } }, select: { id: true } });
    if (existing) throw new ApiError("CONFLICT", "You have already applied to this job.");

    // Resume must belong to the applicant; default to their primary resume.
    let resumeId = input.resumeId;
    if (resumeId) {
      const own = await tx.resume.findFirst({ where: { id: resumeId, candidateProfileId, deletedAt: null }, select: { id: true } });
      if (!own) throw new ApiError("VALIDATION_FAILED", "Choose one of your own resumes", [{ path: "resumeId", message: "Resume not found" }]);
    } else {
      resumeId = (await tx.resume.findFirst({ where: { candidateProfileId, isPrimary: true, deletedAt: null }, select: { id: true } }))?.id;
    }

    // Validate answers against the job's questions.
    const answers = new Map(input.answers.map((a) => [a.questionId, a.answer]));
    const issues: { path: string; message: string }[] = [];
    for (const q of job.questions) {
      const a = answers.get(q.id);
      const empty = a === undefined || a === "" || (Array.isArray(a) && a.length === 0);
      if (q.isRequired && empty) issues.push({ path: `answers.${q.id}`, message: "This question is required" });
      if (empty) continue;
      const options = Array.isArray(q.options) ? (q.options as string[]) : [];
      const bad = (message: string) => issues.push({ path: `answers.${q.id}`, message });
      switch (q.type) {
        case "single_choice":
          if (typeof a !== "string" || !options.includes(a)) bad("Choose one of the listed options");
          break;
        case "multi_choice":
          if (!Array.isArray(a) || a.some((x) => !options.includes(x))) bad("Choose from the listed options");
          break;
        case "yes_no":
          if (typeof a !== "boolean") bad("Answer yes or no");
          break;
        case "number":
          if (typeof a !== "number" || !Number.isFinite(a)) bad("Enter a number");
          break;
        default: // short_text, long_text
          if (typeof a !== "string") bad("Enter a text answer");
      }
    }
    for (const id of answers.keys()) if (!job.questions.some((q) => q.id === id)) issues.push({ path: `answers.${id}`, message: "Unknown question" });
    if (issues.length) throw new ApiError("VALIDATION_FAILED", "Some answers need attention", issues);

    const app = await tx.application.create({
      data: {
        jobRequirementId: jobId,
        candidateProfileId,
        resumeId,
        coverNote: input.coverNote,
        source: "direct",
        history: { create: { toStatus: "applied", actorId: user.id } },
        answers: { create: [...answers].filter(([, a]) => a !== "").map(([jobQuestionId, answer]) => ({ jobQuestionId, answer })) },
      },
      select: { id: true },
    });

    await tx.candidateActivity.create({ data: { candidateProfileId, type: "application.submitted", description: `Applied to ${job.title}`, metadata: { applicationId: app.id } } });

    const employers = await tx.organisationMember.findMany({
      where: { organisationId: job.organisationId, isActive: true, memberRole: { in: ["account_admin", "employer"] } },
      select: { userId: true },
    });
    await notify(tx, {
      userIds: [...employers.map((e) => e.userId), ...job.assignments.map((a) => a.recruiterId)],
      type: "application.received",
      title: `New applicant for ${job.title}`,
      body: `${user.fullName} applied.`,
      link: `/app/employer/pipeline?job=${jobId}`,
    });
    await audit({ actor: user, action: "application.submitted", entityType: "application", entityId: app.id, metadata: { jobId } }, tx);
    return app;
  });
}

/**
 * Moves an application through the pipeline. Enforces the state machine, actor rights,
 * job scoping (recruiter → assigned & own company; consultant → open jobs) and candidate blocks.
 */
export async function changeApplicationStatus(user: SessionUser, applicationId: string, to: ApplicationStatus, note?: string) {
  if (user.role === "candidate" && (to === "joined" || to === "offer_declined")) {
    // Expire a lapsed offer first, outside the transaction, so the refusal below does not roll it back.
    await db.jobOffer.updateMany({ where: { applicationId, application: { candidateProfileId: user.candidateProfileId ?? "" }, status: "extended", expiresAt: { lt: new Date() } }, data: { status: "expired" } });
  }
  return db.$transaction(async (tx) => {
    const isCandidate = user.role === "candidate";
    const app = await tx.application.findFirst({
      where: isCandidate ? { id: applicationId, candidateProfileId: user.candidateProfileId ?? "" } : { AND: [{ id: applicationId }, workableApplicationsWhere(user)] },
      select: { id: true, status: true, candidateProfileId: true, jobRequirement: { select: { id: true, title: true, organisationId: true } }, candidateProfile: { select: { userId: true } } },
    });
    if (!app) throw notFound("Application");

    if (isCandidate) {
      if (!CANDIDATE_TRANSITIONS.includes(to)) throw forbidden("Candidates can only withdraw or respond to an offer.");
      if ((to === "joined" || to === "offer_declined") && app.status !== "offered") throw new ApiError("INVALID_TRANSITION", "You can only respond to an active offer.");
    } else {
      if (!hasPermission(user.role, "application:manage") && !(to === "shortlisted" && hasPermission(user.role, "application:shortlist"))) {
        throw forbidden();
      }
      if (to === "withdrawn") throw forbidden("Only the candidate can withdraw an application.");
      if (to === "joined" || to === "offer_declined") {
        // Employers may record the joining outcome; declining is the candidate's decision.
        if (to === "offer_declined") throw forbidden("Only the candidate can decline an offer.");
      }
    }

    if (isCandidate && (to === "joined" || to === "offer_declined")) {
      // Keep the written offer in step with the candidate's answer; an expired offer can't be accepted.
      const offer = await tx.jobOffer.findFirst({ where: { applicationId: app.id, status: { notIn: ["draft"] } }, orderBy: { createdAt: "desc" }, select: { id: true, status: true } });
      if (offer?.status === "expired") throw new ApiError("INVALID_TRANSITION", "This offer has expired. Contact the employer.");
      if (offer?.status === "extended") await tx.jobOffer.update({ where: { id: offer.id }, data: { status: to === "joined" ? "accepted" : "declined", respondedAt: new Date() } });
    }

    if (!canTransition(app.status, to)) {
      throw new ApiError("INVALID_TRANSITION", `Can't move an application from ${STATUS_LABEL[app.status]} to ${STATUS_LABEL[to]}.`);
    }

    // Optimistic concurrency: only update if nobody changed the status meanwhile.
    const updated = await tx.application.updateMany({ where: { id: app.id, status: app.status }, data: { status: to, statusChangedAt: new Date() } });
    if (updated.count !== 1) throw new ApiError("CONFLICT", "This application was updated by someone else. Refresh and try again.");

    await tx.applicationStatusHistory.create({ data: { applicationId: app.id, fromStatus: app.status, toStatus: to, actorId: user.id, note } });

    if (to === "shortlisted") {
      // The central shortlist (module 3); sourcing (module 8) references it rather than duplicating it.
      const key = { jobRequirementId: app.jobRequirement.id, candidateProfileId: app.candidateProfileId };
      await tx.shortlistEntry.upsert({ where: { jobRequirementId_candidateProfileId: key }, update: {}, create: { ...key, addedById: user.id } });
    }

    if (!isCandidate) {
      await notify(tx, {
        userIds: [app.candidateProfile.userId],
        type: "application.status",
        title: `Application update: ${STATUS_LABEL[to]}`,
        body: `Your application for ${app.jobRequirement.title} moved to ${STATUS_LABEL[to]}.`,
        link: "/app/applications",
      });
    } else {
      const employers = await tx.organisationMember.findMany({ where: { organisationId: app.jobRequirement.organisationId, isActive: true, memberRole: { in: ["account_admin", "employer"] } }, select: { userId: true } });
      await notify(tx, { userIds: employers.map((e) => e.userId), type: "application.candidate_update", title: `Candidate update: ${STATUS_LABEL[to]}`, body: `${user.fullName} — ${app.jobRequirement.title}`, link: `/app/employer/pipeline?job=${app.jobRequirement.id}` });
    }

    await audit({ actor: user, action: "application.status_changed", entityType: "application", entityId: app.id, metadata: { from: app.status, to } }, tx);
    return { id: app.id, from: app.status, to };
  });
}

/**
 * Records one pipeline move inside the caller's transaction: state machine, optimistic concurrency,
 * history and audit. Callers check the actor's rights and scope first.
 */
export async function recordTransition(tx: Tx, user: SessionUser, applicationId: string, from: ApplicationStatus, to: ApplicationStatus, note?: string) {
  if (!canTransition(from, to)) throw new ApiError("INVALID_TRANSITION", `Can't move an application from ${STATUS_LABEL[from]} to ${STATUS_LABEL[to]}.`);
  const updated = await tx.application.updateMany({ where: { id: applicationId, status: from }, data: { status: to, statusChangedAt: new Date() } });
  if (updated.count !== 1) throw new ApiError("CONFLICT", "This application was updated by someone else. Refresh and try again.");
  await tx.applicationStatusHistory.create({ data: { applicationId, fromStatus: from, toStatus: to, actorId: user.id, note } });
  await audit({ actor: user, action: "application.status_changed", entityType: "application", entityId: applicationId, metadata: { from, to } }, tx);
}
