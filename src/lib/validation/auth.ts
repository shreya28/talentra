import { z } from "zod";

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email("Enter a valid email address")
  .max(254);

export const passwordSchema = z
  .string()
  .min(10, "Use at least 10 characters")
  .max(128, "Use at most 128 characters")
  .regex(/[a-z]/, "Include a lowercase letter")
  .regex(/[A-Z]/, "Include an uppercase letter")
  .regex(/[0-9]/, "Include a number");

export const signInSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, "Enter your password").max(128),
});

/** Self-service registration. Only candidates and employers can sign themselves up. */
export const registerSchema = z
  .object({
    accountType: z.enum(["candidate", "employer"]),
    fullName: z.string().trim().min(2, "Enter your full name").max(150),
    email: emailSchema,
    password: passwordSchema,
    organisationName: z.string().trim().max(200).optional(),
    acceptTerms: z.literal(true, { error: "You must accept the terms to continue" }),
  })
  .superRefine((v, ctx) => {
    if (v.accountType === "employer" && (!v.organisationName || v.organisationName.length < 2)) {
      ctx.addIssue({ code: "custom", path: ["organisationName"], message: "Enter your company name" });
    }
  });

export type SignInInput = z.infer<typeof signInSchema>;
export type RegisterInput = z.infer<typeof registerSchema>;
