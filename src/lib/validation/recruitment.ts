import { z } from "zod";

const text = (max: number) => z.string().trim().max(max);

export const interviewCreateSchema = z.object({
  title: text(150).min(2, "Give the interview a title"),
  mode: z.enum(["in_person", "video", "phone"]),
  scheduledAt: z.coerce.date(),
  durationMinutes: z.number().int().min(15).max(480).default(45),
  locationOrLink: text(500).optional().transform((v) => v || undefined),
  interviewerId: z.string().uuid().optional(),
});
export type InterviewCreateInput = z.infer<typeof interviewCreateSchema>;

export const interviewUpdateSchema = z.union([
  z.object({ action: z.literal("reschedule"), scheduledAt: z.coerce.date(), durationMinutes: z.number().int().min(15).max(480).optional() }),
  z.object({ action: z.enum(["complete", "cancel", "no_show"]) }),
]);
export type InterviewUpdateInput = z.infer<typeof interviewUpdateSchema>;

export const feedbackSchema = z.object({
  rating: z.number().int().min(1).max(5),
  recommendation: z.enum(["strong_yes", "yes", "neutral", "no", "strong_no"]),
  strengths: text(2000).optional().transform((v) => v || undefined),
  concerns: text(2000).optional().transform((v) => v || undefined),
});
export type FeedbackInput = z.infer<typeof feedbackSchema>;

/** Rupee amounts as strings, so no precision is lost on the way to Decimal(18,2). */
const rupees = z
  .union([z.string(), z.number()])
  .transform((v) => String(v).replace(/,/g, "").trim())
  .refine((v) => /^\d{1,13}(\.\d{1,2})?$/.test(v) && Number(v) > 0, "Enter an amount in rupees, up to two decimals");

export const offerCreateSchema = z.object({
  title: text(200).min(2, "Enter the position offered"),
  salary: rupees,
  joiningDate: z.coerce.date().optional(),
  expiresInDays: z.number().int().min(1).max(60).default(7),
});
export type OfferCreateInput = z.infer<typeof offerCreateSchema>;

export const offerResponseSchema = z.object({ response: z.enum(["accept", "decline"]) });

export const sourcingCreateSchema = z.object({
  jobId: z.string().uuid(),
  consultantId: z.string().uuid(),
  targetCount: z.number().int().min(1).max(50).default(5),
  message: text(2000).optional().transform((v) => v || undefined),
});

export const sourcingRespondSchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("accept") }),
  z.object({ action: z.literal("decline"), reason: text(500).min(3, "Give a short reason") }),
  z.object({ action: z.literal("complete") }),
  z.object({ action: z.literal("cancel") }),
]);

export const submissionSchema = z.object({ candidateProfileId: z.string().uuid(), note: text(1000).optional().transform((v) => v || undefined) });

export const outreachSchema = z.object({
  subject: text(200).min(3, "Add a subject"),
  body: text(4000).min(10, "Write a message of at least 10 characters"),
  jobId: z.string().uuid().optional(),
  candidateProfileIds: z.array(z.string().uuid()).min(1, "Choose at least one candidate").max(100),
});

export const recommendSchema = z.object({
  jobId: z.string().uuid(),
  studentIds: z.array(z.string().uuid()).min(1, "Choose at least one student").max(500),
  note: text(500).optional().transform((v) => v || undefined),
});

export const ownInstitutionSchema = z.object({
  institutionId: z.string().uuid().nullable(),
  enrolmentNumber: text(40).optional().transform((v) => v || undefined),
  graduationYear: z.number().int().min(1990).max(2040).optional(),
});

export const assessmentSubmitSchema = z.object({
  startedAt: z.number().int().positive(),
  token: z.string().min(10).max(200),
  answers: z.array(z.number().int().min(0).max(9).nullable()).max(100),
});

export const masterKindSchema = z.enum(["skill", "city", "qualification", "industry", "job_role"]);
export const masterCreateSchema = z.object({
  name: text(150).pipe(z.string().min(2, "At least 2 characters")),
  extra: text(80).optional(),
  stateId: z.string().uuid().optional(),
});
export const masterUpdateSchema = z.object({
  name: text(150).pipe(z.string().min(2, "At least 2 characters")).optional(),
  isActive: z.boolean().optional(),
}).refine((v) => v.name !== undefined || v.isActive !== undefined, "Nothing to change");

export const restrictionSchema = z.object({
  target: z.enum(["user", "organisation"]),
  id: z.string().uuid(),
  reason: text(500).pipe(z.string().min(5, "Give a reason (5+ characters)")),
});
export const liftSchema = z.object({ note: text(500).pipe(z.string().min(5, "Give a reason (5+ characters)")) });
