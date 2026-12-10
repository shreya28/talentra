import { z } from "zod";
import { emailSchema, passwordSchema } from "./auth";

const optionalText = (max: number) =>
  z.string().trim().max(max).transform((v) => (v === "" ? null : v)).nullable().optional();

export const SIZE_BANDS = ["1-10", "11-50", "51-200", "201-500", "501-1000", "1001-5000", "5000+"] as const;

/** Indian GSTIN: 15 characters, state code + PAN + entity + Z + checksum. Format only; not verified online. */
const GSTIN = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
/** Indian CIN: 21 characters. Format only. */
const CIN = /^[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}$/;

export const organisationUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    legalName: optionalText(250),
    website: z
      .string()
      .trim()
      .max(300)
      .transform((v) => (v === "" ? null : v))
      .nullable()
      .optional()
      .refine((v) => v == null || /^https:\/\/[^\s]+\.[^\s]+$/.test(v), "Use a full https:// address"),
    description: optionalText(4000),
    sizeBand: z.enum(SIZE_BANDS).nullable().optional(),
    industryId: z.uuid().nullable().optional(),
    taxIdentifier: optionalText(30)
      .transform((v) => (v ? v.toUpperCase() : v))
      .refine((v) => v == null || GSTIN.test(v), "Enter a valid 15-character GSTIN"),
    registrationNumber: optionalText(40)
      .transform((v) => (v ? v.toUpperCase() : v))
      .refine((v) => v == null || CIN.test(v), "Enter a valid 21-character CIN"),
  })
  .partial()
  .strict();

export const locationSchema = z
  .object({
    label: z.string().trim().min(2).max(120),
    addressLine1: optionalText(200),
    addressLine2: optionalText(200),
    cityId: z.uuid(),
    postalCode: optionalText(12).refine((v) => v == null || /^[1-9][0-9]{5}$/.test(v), "Enter a 6-digit PIN code"),
    isHeadquarters: z.boolean().optional(),
  })
  .strict();

export const MEMBER_ROLES = ["account_admin", "employer", "recruiter", "consultant", "placement_officer"] as const;
export type MemberRole = (typeof MEMBER_ROLES)[number];

export const invitationSchema = z
  .object({ email: emailSchema, memberRole: z.enum(MEMBER_ROLES), title: optionalText(120) })
  .strict();

export const memberUpdateSchema = z
  .object({ memberRole: z.enum(MEMBER_ROLES).optional(), title: optionalText(120), isActive: z.boolean().optional() })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

export const verificationDecisionSchema = z
  .object({ decision: z.enum(["verified", "rejected"]), note: z.string().trim().min(5).max(500) })
  .strict();

/** Accepting an invitation either creates the account (new email) or joins with the signed-in account. */
export const acceptInvitationSchema = z.union([
  z.object({ mode: z.literal("new"), fullName: z.string().trim().min(2).max(150), password: passwordSchema, acceptTerms: z.literal(true) }).strict(),
  z.object({ mode: z.literal("existing") }).strict(),
]);

export const assignmentSchema = z.object({ recruiterId: z.uuid() }).strict();

export type OrganisationUpdate = z.infer<typeof organisationUpdateSchema>;
export type LocationInput = z.infer<typeof locationSchema>;
