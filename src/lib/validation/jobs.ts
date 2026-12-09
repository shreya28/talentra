import { z } from "zod";

const uuid = z.string().uuid();
const optionalUuid = z.preprocess((v) => (v === "" ? undefined : v), uuid.optional());

export const jobSearchSchema = z.object({
  q: z.string().trim().max(100).optional().transform((v) => v || undefined),
  city: optionalUuid,
  workType: optionalUuid,
  employmentType: optionalUuid,
  minSalary: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(100_000_000).optional()),
  maxExperience: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(50).optional()),
  sort: z.enum(["recent", "salary"]).default("recent"),
  page: z.coerce.number().int().min(1).max(500).default(1),
});
export type JobSearch = z.infer<typeof jobSearchSchema>;

const money = z.coerce.number().min(0).max(1_000_000_000).multipleOf(0.01);

export const jobUpsertSchema = z
  .object({
    title: z.string().trim().min(3, "Enter a job title").max(200),
    description: z.string().trim().min(50, "Describe the role in at least 50 characters").max(20000),
    responsibilities: z.string().trim().max(10000).optional(),
    jobRoleId: optionalUuid,
    employmentTypeId: z.string().uuid("Choose an employment type"),
    workTypeId: z.string().uuid("Choose a work type"),
    cityId: optionalUuid,
    positions: z.coerce.number().int().min(1).max(1000),
    experienceMinYears: z.coerce.number().int().min(0).max(50),
    experienceMaxYears: z.preprocess((v) => (v === "" ? undefined : v), z.coerce.number().int().min(0).max(50).optional()),
    salaryMin: z.preprocess((v) => (v === "" ? undefined : v), money.optional()),
    salaryMax: z.preprocess((v) => (v === "" ? undefined : v), money.optional()),
    currencyCode: z.string().regex(/^[A-Z]{3}$/).default("INR"),
    isSalaryVisible: z.boolean().default(true),
    isOpenToConsultants: z.boolean().default(false),
    skillIds: z.array(uuid).min(1, "Add at least one skill").max(20, "Add at most 20 skills"),
    expiresInDays: z.coerce.number().int().min(7).max(180).default(60),
    questions: z
      .array(
        z.object({
          prompt: z.string().trim().min(5).max(500),
          type: z.enum(["short_text", "long_text", "single_choice", "multi_choice", "yes_no", "number"]),
          options: z.array(z.string().trim().min(1).max(100)).max(20).optional(),
          isRequired: z.boolean().default(true),
        }),
      )
      .max(10)
      .default([]),
  })
  .superRefine((v, ctx) => {
    if (v.salaryMin !== undefined && v.salaryMax !== undefined && v.salaryMin > v.salaryMax) {
      ctx.addIssue({ code: "custom", path: ["salaryMax"], message: "Maximum must be at least the minimum" });
    }
    if (v.experienceMaxYears !== undefined && v.experienceMaxYears < v.experienceMinYears) {
      ctx.addIssue({ code: "custom", path: ["experienceMaxYears"], message: "Maximum must be at least the minimum" });
    }
    v.questions.forEach((q, i) => {
      if ((q.type === "single_choice" || q.type === "multi_choice") && (!q.options || q.options.length < 2)) {
        ctx.addIssue({ code: "custom", path: ["questions", i, "options"], message: "Choice questions need at least two options" });
      }
    });
  });
export type JobUpsertInput = z.infer<typeof jobUpsertSchema>;

export const applySchema = z.object({
  resumeId: uuid.optional(),
  coverNote: z.string().trim().max(3000).optional(),
  answers: z.array(z.object({ questionId: uuid, answer: z.union([z.string().max(5000), z.array(z.string().max(200)).max(20), z.number(), z.boolean()]) })).max(20).default([]),
});
export type ApplyInput = z.infer<typeof applySchema>;

export const statusChangeSchema = z.object({
  status: z.enum(["applied", "shortlisted", "interview", "offered", "joined", "rejected", "withdrawn", "cancelled", "offer_declined"]),
  note: z.string().trim().max(1000).optional(),
});
