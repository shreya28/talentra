import { z } from "zod";

/** Rupee amounts as strings with at most two decimals, so no floating-point rounding. */
const rupees = z.string().trim().regex(/^\d{1,8}(\.\d{1,2})?$/, "Enter an amount in rupees, e.g. 25000 or 25000.50");
const signedRupees = z.string().trim().regex(/^-?\d{1,8}(\.\d{1,2})?$/, "Enter an amount in rupees; use a minus sign to deduct");
const idempotencyKey = z.string().trim().min(8).max(64).regex(/^[A-Za-z0-9_-]+$/);
const date = z.coerce.date();

export const seatSchema = z.object({ userId: z.uuid() }).strict();

export const licenceCreateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    seatLimit: z.number().int().min(1).max(10_000),
    devicesPerUser: z.number().int().min(1).max(20).default(3),
    sessionsPerUser: z.number().int().min(1).max(20).default(5),
    validFrom: date,
    validTo: date,
  })
  .strict();

export const licenceUpdateSchema = z
  .object({
    name: z.string().trim().min(2).max(120),
    seatLimit: z.number().int().min(1).max(10_000),
    devicesPerUser: z.number().int().min(1).max(20),
    sessionsPerUser: z.number().int().min(1).max(20),
    validTo: date,
    status: z.enum(["active", "suspended"]),
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

export const FEATURES = ["seats", "job_posts", "profile_downloads", "outreach_messages"] as const;
const entitlements = z
  .array(z.object({ feature: z.enum(FEATURES), quantity: z.number().int().min(-1).max(1_000_000) }).strict())
  .max(FEATURES.length)
  .refine((a) => new Set(a.map((e) => e.feature)).size === a.length, "Each feature once");

export const planCreateSchema = z
  .object({
    code: z.string().trim().min(3).max(40).regex(/^[a-z0-9_]+$/, "Lowercase letters, digits and underscores"),
    name: z.string().trim().min(2).max(100),
    audience: z.enum(["employer", "consultant", "candidate"]),
    interval: z.enum(["monthly", "quarterly", "yearly"]),
    price: rupees,
    entitlements,
  })
  .strict();

export const planUpdateSchema = z
  .object({ name: z.string().trim().min(2).max(100), price: rupees, isActive: z.boolean(), entitlements })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

export const subscriptionStartSchema = z
  .object({ planId: z.uuid(), status: z.enum(["active", "trialing"]), periodStart: date, periodEnd: date })
  .strict();

export const adjustmentSchema = z.object({ amount: signedRupees, note: z.string().trim().min(5).max(300), idempotencyKey }).strict();

export const manualPaymentSchema = z
  .object({ amount: rupees, reference: z.string().trim().min(4).max(120), note: z.string().trim().max(300).optional(), idempotencyKey })
  .strict();
