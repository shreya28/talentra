import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, notFound } from "@/lib/api/errors";
import { workableApplicationsWhere } from "@/lib/auth/policy";
import type { SessionUser } from "@/lib/auth/session";
import type { OfferCreateInput } from "@/lib/validation/recruitment";
import { recordTransition } from "./applications";
import { notify } from "./notify";

const DAY = 86_400_000;
const rupees = (v: Prisma.Decimal | string) => `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;

export function workableOffersWhere(user: SessionUser): Prisma.JobOfferWhereInput {
  return { application: workableApplicationsWhere(user) };
}

/** Extends a written offer to a candidate who has been interviewed; the application moves to Offered. */
export async function createOffer(user: SessionUser, applicationId: string, input: OfferCreateInput) {
  if (input.joiningDate && input.joiningDate.getTime() < Date.now() - DAY) {
    throw new ApiError("VALIDATION_FAILED", "The joining date has passed", [{ path: "joiningDate", message: "Choose today or a later date" }]);
  }
  return db.$transaction(async (tx) => {
    const app = await tx.application.findFirst({
      where: { AND: [{ id: applicationId }, workableApplicationsWhere(user)] },
      select: { id: true, status: true, jobRequirement: { select: { title: true } }, candidateProfile: { select: { userId: true } } },
    });
    if (!app) throw notFound("Application");
    if (app.status !== "interview") throw new ApiError("INVALID_TRANSITION", "Interview the candidate before making an offer.");
    const open = await tx.jobOffer.count({ where: { applicationId: app.id, status: { in: ["draft", "extended"] } } });
    if (open) throw new ApiError("CONFLICT", "This candidate already has an open offer.");

    const offer = await tx.jobOffer.create({
      data: { applicationId: app.id, createdById: user.id, title: input.title, salary: input.salary, joiningDate: input.joiningDate, expiresAt: new Date(Date.now() + input.expiresInDays * DAY), status: "extended" },
      select: { id: true, expiresAt: true },
    });
    await recordTransition(tx, user, app.id, "interview", "offered", "Offer extended");
    await notify(tx, {
      userIds: [app.candidateProfile.userId],
      type: "offer.extended",
      title: `Offer received: ${app.jobRequirement.title}`,
      body: `${input.title}, ${rupees(input.salary)} a year. Respond within ${input.expiresInDays} days.`,
      link: "/app/applications",
    });
    // The salary is personal to the candidate, so the audit records the offer, not the amount.
    await audit({ actor: user, action: "offer.extended", entityType: "job_offer", entityId: offer.id, metadata: { applicationId: app.id } }, tx);
    return offer;
  });
}

/** Withdraws an open offer. The application closes as Cancelled, which the state machine allows from Offered. */
export async function withdrawOffer(user: SessionUser, offerId: string) {
  return db.$transaction(async (tx) => {
    const offer = await tx.jobOffer.findFirst({
      where: { AND: [{ id: offerId }, workableOffersWhere(user)] },
      select: { id: true, status: true, application: { select: { id: true, status: true, jobRequirement: { select: { title: true } }, candidateProfile: { select: { userId: true } } } } },
    });
    if (!offer) throw notFound("Offer");
    if (offer.status !== "extended" && offer.status !== "draft") throw new ApiError("INVALID_TRANSITION", "Only an open offer can be withdrawn.");
    await tx.jobOffer.update({ where: { id: offer.id }, data: { status: "withdrawn" } });
    if (offer.application.status === "offered") await recordTransition(tx, user, offer.application.id, "offered", "cancelled", "Offer withdrawn");
    await notify(tx, { userIds: [offer.application.candidateProfile.userId], type: "offer.withdrawn", title: `Offer withdrawn: ${offer.application.jobRequirement.title}`, body: "The employer withdrew this offer.", link: "/app/applications" });
    await audit({ actor: user, action: "offer.withdrawn", entityType: "job_offer", entityId: offer.id }, tx);
    return { id: offer.id, status: "withdrawn" as const };
  });
}

/** Marks open offers past their deadline as expired. Safe to run repeatedly. */
export async function expireOffers(now = new Date()) {
  const r = await db.jobOffer.updateMany({ where: { status: "extended", expiresAt: { lt: now } }, data: { status: "expired" } });
  return r.count;
}

export async function listOffers(user: SessionUser) {
  await expireOffers();
  return db.jobOffer.findMany({
    where: workableOffersWhere(user),
    orderBy: { createdAt: "desc" },
    take: 300,
    select: {
      id: true, title: true, salary: true, currencyCode: true, joiningDate: true, expiresAt: true, status: true, respondedAt: true, createdAt: true,
      createdBy: { select: { fullName: true } },
      application: { select: { id: true, jobRequirement: { select: { id: true, title: true } }, candidateProfile: { select: { user: { select: { fullName: true } } } } } },
    },
  });
}

/** The candidate's own offers, newest first. */
export async function candidateOffers(user: SessionUser) {
  if (!user.candidateProfileId) return [];
  await expireOffers();
  return db.jobOffer.findMany({
    where: { application: { candidateProfileId: user.candidateProfileId }, status: { not: "draft" } },
    orderBy: { createdAt: "desc" },
    select: { id: true, applicationId: true, title: true, salary: true, currencyCode: true, joiningDate: true, expiresAt: true, status: true },
  });
}
