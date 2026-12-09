import type { ApplicationStatus } from "@/generated/prisma/enums";

/**
 * Application state machine. Main flow: applied → shortlisted → interview → offered → joined.
 * Terminal states: joined, rejected, withdrawn, cancelled, offer_declined.
 */
export const TRANSITIONS: Record<ApplicationStatus, readonly ApplicationStatus[]> = {
  applied: ["shortlisted", "rejected", "withdrawn", "cancelled"],
  shortlisted: ["interview", "rejected", "withdrawn", "cancelled"],
  interview: ["offered", "rejected", "withdrawn", "cancelled", "shortlisted"],
  offered: ["joined", "offer_declined", "withdrawn", "cancelled"],
  joined: [],
  rejected: ["shortlisted"], // allow reconsideration
  withdrawn: [],
  cancelled: [],
  offer_declined: [],
};

/** Who may perform a transition. Candidates can only withdraw or respond to an offer. */
export const CANDIDATE_TRANSITIONS: readonly ApplicationStatus[] = ["withdrawn", "joined", "offer_declined"];

export function canTransition(from: ApplicationStatus, to: ApplicationStatus) {
  return TRANSITIONS[from].includes(to);
}

export const PIPELINE_COLUMNS: ApplicationStatus[] = ["applied", "shortlisted", "interview", "offered", "joined"];

export const STATUS_LABEL: Record<ApplicationStatus, string> = {
  applied: "Applied",
  shortlisted: "Shortlisted",
  interview: "Interview",
  offered: "Offered",
  joined: "Joined",
  rejected: "Rejected",
  withdrawn: "Withdrawn",
  cancelled: "Cancelled",
  offer_declined: "Offer declined",
};

export const STATUS_TONE: Record<ApplicationStatus, "neutral" | "brand" | "info" | "warning" | "success" | "danger"> = {
  applied: "neutral",
  shortlisted: "brand",
  interview: "info",
  offered: "warning",
  joined: "success",
  rejected: "danger",
  withdrawn: "neutral",
  cancelled: "neutral",
  offer_declined: "danger",
};
