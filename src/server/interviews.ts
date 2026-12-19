import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import type { InterviewStatus } from "@/generated/prisma/enums";
import { db, type Tx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, notFound } from "@/lib/api/errors";
import { workableApplicationsWhere } from "@/lib/auth/policy";
import type { SessionUser } from "@/lib/auth/session";
import type { FeedbackInput, InterviewCreateInput, InterviewUpdateInput } from "@/lib/validation/recruitment";
import { recordTransition } from "./applications";
import { notify } from "./notify";

const MODE_LABEL = { in_person: "In person", video: "Video call", phone: "Phone" } as const;
const when = (d: Date) => d.toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/** Interviews on applications the user may work (same scope as the pipeline, blocks included). */
export function workableInterviewsWhere(user: SessionUser): Prisma.InterviewWhereInput {
  return { application: workableApplicationsWhere(user) };
}

async function workableApplication(tx: Tx, user: SessionUser, applicationId: string) {
  const app = await tx.application.findFirst({
    where: { AND: [{ id: applicationId }, workableApplicationsWhere(user)] },
    select: {
      id: true, status: true,
      jobRequirement: { select: { id: true, title: true, organisationId: true, assignments: { select: { recruiterId: true } } } },
      candidateProfile: { select: { userId: true, user: { select: { fullName: true } } } },
    },
  });
  if (!app) throw notFound("Application");
  return app;
}

/** An interviewer must belong to the hiring company (or be a recruiter assigned to the job). */
async function assertInterviewer(tx: Tx, interviewerId: string, job: { organisationId: string; assignments: { recruiterId: string }[] }) {
  if (job.assignments.some((a) => a.recruiterId === interviewerId)) return;
  const member = await tx.organisationMember.findFirst({ where: { organisationId: job.organisationId, userId: interviewerId, isActive: true, user: { status: "active" } }, select: { id: true } });
  if (!member) throw new ApiError("VALIDATION_FAILED", "Choose an interviewer from the hiring company", [{ path: "interviewerId", message: "Not a member of this company" }]);
}

export async function interviewerOptions(user: SessionUser, applicationId: string) {
  const app = await workableApplication(db, user, applicationId);
  const members = await db.organisationMember.findMany({
    where: { organisationId: app.jobRequirement.organisationId, isActive: true, user: { status: "active" } },
    select: { user: { select: { id: true, fullName: true } } },
    orderBy: { user: { fullName: "asc" } },
  });
  return members.map((m) => m.user);
}

export async function scheduleInterview(user: SessionUser, applicationId: string, input: InterviewCreateInput) {
  if (input.scheduledAt.getTime() < Date.now() - 60_000) {
    throw new ApiError("VALIDATION_FAILED", "Choose a time in the future", [{ path: "scheduledAt", message: "This time has passed" }]);
  }
  return db.$transaction(async (tx) => {
    const app = await workableApplication(tx, user, applicationId);
    if (app.status !== "shortlisted" && app.status !== "interview") {
      throw new ApiError("INVALID_TRANSITION", "Shortlist the candidate before scheduling an interview.");
    }
    const interviewerId = input.interviewerId ?? user.id;
    if (input.interviewerId) await assertInterviewer(tx, interviewerId, app.jobRequirement);
    if (input.mode === "in_person" && !input.locationOrLink) {
      throw new ApiError("VALIDATION_FAILED", "Add the address for an in-person interview", [{ path: "locationOrLink", message: "Required for in-person interviews" }]);
    }

    const round = (await tx.interview.count({ where: { applicationId: app.id, status: { not: "cancelled" } } })) + 1;
    const interview = await tx.interview.create({
      data: {
        applicationId: app.id, round, title: input.title, mode: input.mode, scheduledAt: input.scheduledAt,
        durationMinutes: input.durationMinutes, locationOrLink: input.locationOrLink, interviewerId, scheduledById: user.id,
      },
      select: { id: true, round: true },
    });
    if (app.status === "shortlisted") await recordTransition(tx, user, app.id, "shortlisted", "interview", `Interview round ${round} scheduled`);

    await notify(tx, {
      userIds: [app.candidateProfile.userId],
      type: "interview.scheduled",
      title: `Interview scheduled: ${app.jobRequirement.title}`,
      body: `${input.title}, ${MODE_LABEL[input.mode]}, ${when(input.scheduledAt)} IST.`,
      link: "/app/applications",
    });
    if (interviewerId !== user.id) {
      await notify(tx, { userIds: [interviewerId], type: "interview.assigned", title: `You are interviewing ${app.candidateProfile.user.fullName}`, body: `${app.jobRequirement.title}, ${when(input.scheduledAt)} IST.`, link: "/app/employer/interviews" });
    }
    await audit({ actor: user, action: "interview.scheduled", entityType: "interview", entityId: interview.id, metadata: { applicationId: app.id, round } }, tx);
    return interview;
  });
}

const NEXT_STATUS: Record<"complete" | "cancel" | "no_show", InterviewStatus> = { complete: "completed", cancel: "cancelled", no_show: "no_show" };

export async function updateInterview(user: SessionUser, interviewId: string, input: InterviewUpdateInput) {
  return db.$transaction(async (tx) => {
    const iv = await tx.interview.findFirst({
      where: { AND: [{ id: interviewId }, workableInterviewsWhere(user)] },
      select: { id: true, status: true, title: true, scheduledAt: true, application: { select: { candidateProfile: { select: { userId: true } }, jobRequirement: { select: { title: true } } } } },
    });
    if (!iv) throw notFound("Interview");
    if (iv.status !== "scheduled") throw new ApiError("INVALID_TRANSITION", "Only a scheduled interview can be changed.");

    if (input.action === "reschedule") {
      if (input.scheduledAt.getTime() < Date.now() - 60_000) throw new ApiError("VALIDATION_FAILED", "Choose a time in the future", [{ path: "scheduledAt", message: "This time has passed" }]);
      await tx.interview.update({ where: { id: iv.id }, data: { scheduledAt: input.scheduledAt, ...(input.durationMinutes ? { durationMinutes: input.durationMinutes } : {}) } });
      await notify(tx, { userIds: [iv.application.candidateProfile.userId], type: "interview.rescheduled", title: `Interview moved: ${iv.application.jobRequirement.title}`, body: `${iv.title} is now on ${when(input.scheduledAt)} IST.`, link: "/app/applications" });
      await audit({ actor: user, action: "interview.rescheduled", entityType: "interview", entityId: iv.id, metadata: { from: iv.scheduledAt.toISOString(), to: input.scheduledAt.toISOString() } }, tx);
      return { id: iv.id, status: iv.status };
    }

    if (input.action !== "cancel" && iv.scheduledAt.getTime() > Date.now()) {
      throw new ApiError("INVALID_TRANSITION", "An interview can be marked done or missed only after its start time.");
    }
    const status = NEXT_STATUS[input.action];
    await tx.interview.update({ where: { id: iv.id }, data: { status } });
    if (status === "cancelled") {
      await notify(tx, { userIds: [iv.application.candidateProfile.userId], type: "interview.cancelled", title: `Interview cancelled: ${iv.application.jobRequirement.title}`, body: `${iv.title} on ${when(iv.scheduledAt)} IST was cancelled.`, link: "/app/applications" });
    }
    await audit({ actor: user, action: `interview.${status}`, entityType: "interview", entityId: iv.id }, tx);
    return { id: iv.id, status };
  });
}

export async function addFeedback(user: SessionUser, interviewId: string, input: FeedbackInput) {
  return db.$transaction(async (tx) => {
    const iv = await tx.interview.findFirst({ where: { AND: [{ id: interviewId }, workableInterviewsWhere(user)] }, select: { id: true, status: true, scheduledAt: true } });
    if (!iv) throw notFound("Interview");
    if (iv.status === "cancelled") throw new ApiError("INVALID_TRANSITION", "A cancelled interview takes no feedback.");
    if (iv.scheduledAt.getTime() > Date.now()) throw new ApiError("INVALID_TRANSITION", "Feedback opens once the interview has started.");
    const existing = await tx.interviewFeedback.findUnique({ where: { interviewId_authorId: { interviewId: iv.id, authorId: user.id } }, select: { id: true } });
    if (existing) throw new ApiError("CONFLICT", "You have already given feedback on this interview.");
    const fb = await tx.interviewFeedback.create({ data: { interviewId: iv.id, authorId: user.id, ...input }, select: { id: true } });
    if (iv.status === "scheduled") await tx.interview.update({ where: { id: iv.id }, data: { status: "completed" } });
    // The notes stay out of the audit log; only the fact and the score are recorded.
    await audit({ actor: user, action: "interview.feedback_added", entityType: "interview", entityId: iv.id, metadata: { rating: input.rating, recommendation: input.recommendation } }, tx);
    return fb;
  });
}

export async function listInterviews(user: SessionUser, range: "upcoming" | "past") {
  const now = new Date();
  const rows = await db.interview.findMany({
    where: {
      AND: [
        workableInterviewsWhere(user),
        range === "upcoming" ? { status: "scheduled", scheduledAt: { gte: new Date(now.getTime() - 2 * 3600_000) } } : { OR: [{ status: { not: "scheduled" } }, { scheduledAt: { lt: new Date(now.getTime() - 2 * 3600_000) } }] },
      ],
    },
    orderBy: { scheduledAt: range === "upcoming" ? "asc" : "desc" },
    take: 200,
    select: {
      id: true, round: true, title: true, mode: true, scheduledAt: true, durationMinutes: true, locationOrLink: true, status: true,
      interviewer: { select: { id: true, fullName: true } },
      application: { select: { id: true, status: true, jobRequirement: { select: { id: true, title: true } }, candidateProfile: { select: { user: { select: { fullName: true } } } } } },
      feedback: { select: { authorId: true, rating: true, recommendation: true, strengths: true, concerns: true, author: { select: { fullName: true } } } },
    },
  });
  return rows;
}

/** A candidate's own interviews: times and places only, never the interviewers' feedback. */
export async function candidateInterviews(user: SessionUser) {
  if (!user.candidateProfileId) return [];
  return db.interview.findMany({
    where: { application: { candidateProfileId: user.candidateProfileId }, status: { in: ["scheduled", "completed"] } },
    orderBy: { scheduledAt: "asc" },
    select: { id: true, applicationId: true, round: true, title: true, mode: true, scheduledAt: true, durationMinutes: true, locationOrLink: true, status: true },
  });
}
