import "server-only";
import { Prisma } from "@/generated/prisma/client";
import { db, type Tx } from "@/lib/db";
import { audit } from "@/lib/audit";
import { ApiError, forbidden, notFound } from "@/lib/api/errors";
import { hasPermission } from "@/lib/auth/permissions";
import type { SessionUser } from "@/lib/auth/session";
import { canManageOrganisation } from "./organisations";
import { notify } from "./notify";

/**
 * Billing back office: licences and seats, plans, subscriptions and the organisation wallet.
 *
 * No payment gateway is configured, so nothing here takes money online. Payments received
 * outside the platform (for example a bank transfer) are recorded by a super administrator,
 * who is named on the record. Wallet entries are append-only: corrections are new entries.
 */

const isBillingAdmin = (u: SessionUser) => hasPermission(u.role, "billing:manage_all");
const D = (v: Prisma.Decimal | string | number) => new Prisma.Decimal(v);
const money = (v: Prisma.Decimal | null | undefined) => (v == null ? null : v.toFixed(2));

function assertBillingAdmin(user: SessionUser) {
  if (!isBillingAdmin(user)) throw forbidden("Only a super administrator can do this.");
}

/** Organisation administrators see their own billing; super administrators see any. Others: 404. */
async function billingScopeOrThrow(user: SessionUser, organisationId: string) {
  const org = await db.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { id: true, name: true, type: true } });
  if (!org) throw notFound("Organisation");
  if (isBillingAdmin(user)) return org;
  const member = await db.organisationMember.findFirst({ where: { organisationId, userId: user.id, isActive: true }, select: { memberRole: true } });
  if (!member) throw notFound("Organisation");
  if (member.memberRole !== "account_admin" || !hasPermission(user.role, "billing:manage_own")) {
    await audit({ actor: user, action: "billing.access_denied", entityType: "organisation", entityId: organisationId, outcome: "denied" });
    throw forbidden("Only organisation administrators can see billing.");
  }
  return org;
}

export function licenceState(l: { status: string; validFrom: Date; validTo: Date }, now = new Date()) {
  if (l.status === "suspended") return "suspended" as const;
  if (l.status === "expired" || l.validTo <= now) return "expired" as const;
  if (l.validFrom > now) return "scheduled" as const;
  return "active" as const;
}

async function currentSubscription(client: Tx | typeof db, organisationId: string) {
  return client.subscription.findFirst({
    where: { organisationId, status: { in: ["active", "trialing", "past_due"] } },
    orderBy: { currentPeriodStart: "desc" },
    select: {
      id: true, status: true, currentPeriodStart: true, currentPeriodEnd: true, autoRenew: true,
      subscriptionPlan: { select: { id: true, code: true, name: true, interval: true, price: true, currencyCode: true, entitlements: { select: { feature: true, quantity: true } } } },
    },
  });
}

// ---------------------------------------------------------------------------------------- overview
export async function billingOverview(user: SessionUser, organisationId: string) {
  const org = await billingScopeOrThrow(user, organisationId);
  const now = new Date();
  const [subscription, licences, members, wallet, payments] = await Promise.all([
    currentSubscription(db, organisationId),
    db.licence.findMany({
      where: { organisationId },
      orderBy: [{ validTo: "desc" }],
      select: {
        id: true, name: true, seatLimit: true, devicesPerUser: true, sessionsPerUser: true, validFrom: true, validTo: true, status: true,
        seats: { where: { releasedAt: null }, orderBy: { assignedAt: "asc" }, select: { id: true, assignedAt: true, user: { select: { id: true, fullName: true } } } },
      },
    }),
    db.organisationMember.findMany({ where: { organisationId, isActive: true }, orderBy: { joinedAt: "asc" }, select: { memberRole: true, user: { select: { id: true, fullName: true } } } }),
    db.wallet.findUnique({ where: { organisationId_currencyCode: { organisationId, currencyCode: "INR" } }, select: { id: true, balance: true, currencyCode: true } }),
    db.paymentOrder.findMany({
      where: { ledgerEntries: { some: { wallet: { organisationId } } } },
      orderBy: { createdAt: "desc" },
      take: 20,
      select: { id: true, purpose: true, amount: true, currencyCode: true, status: true, provider: true, providerPaymentRef: true, createdAt: true, recordedBy: { select: { fullName: true } } },
    }),
  ]);

  // Usage this period, counted from the records themselves.
  const period = subscription ? { gte: subscription.currentPeriodStart, lt: subscription.currentPeriodEnd } : null;
  const activeLicences = licences.filter((l) => licenceState(l, now) === "active");
  const [jobPosts, profileDownloads] = period
    ? await Promise.all([
        db.jobRequirement.count({ where: { organisationId, createdAt: period } }),
        db.profileDownload.count({ where: { createdAt: period, downloadedBy: { memberships: { some: { organisationId } } } } }),
      ])
    : [null, null];
  const usage: Record<string, number | null> = {
    seats: activeLicences.reduce((n, l) => n + l.seats.length, 0),
    job_posts: jobPosts,
    profile_downloads: profileDownloads,
  };

  const seated = new Set(activeLicences.flatMap((l) => l.seats.map((s) => s.user.id)));
  return {
    organisation: org,
    subscription: subscription && {
      ...subscription,
      subscriptionPlan: { ...subscription.subscriptionPlan, price: money(subscription.subscriptionPlan.price) },
      entitlements: subscription.subscriptionPlan.entitlements.map((e) => ({ ...e, used: usage[e.feature] ?? null })),
    },
    licences: licences.map((l) => ({ ...l, state: licenceState(l, now) })),
    unseatedMembers: members.filter((m) => !seated.has(m.user.id)).map((m) => ({ id: m.user.id, name: m.user.fullName, memberRole: m.memberRole })),
    wallet: { balance: money(wallet?.balance) ?? "0.00", currencyCode: wallet?.currencyCode ?? "INR" },
    payments: payments.map((p) => ({ ...p, amount: money(p.amount) })),
    canManageSeats: await canManageOrganisation(user, organisationId),
    canAdminister: isBillingAdmin(user),
    onlinePayments: false as const,
  };
}

export async function walletLedger(user: SessionUser, organisationId: string, page: number) {
  await billingScopeOrThrow(user, organisationId);
  const take = 25;
  const where = { wallet: { organisationId } };
  const [rows, total] = await Promise.all([
    db.walletLedgerEntry.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * take,
      take,
      select: { id: true, type: true, reason: true, amount: true, balanceAfter: true, currencyCode: true, note: true, createdAt: true, createdBy: { select: { fullName: true } }, paymentOrder: { select: { provider: true, providerPaymentRef: true } } },
    }),
    db.walletLedgerEntry.count({ where }),
  ]);
  return { rows: rows.map((r) => ({ ...r, amount: money(r.amount), balanceAfter: money(r.balanceAfter) })), total, page, pageSize: take };
}

// ----------------------------------------------------------------------------------------- seats
export async function assignSeat(user: SessionUser, organisationId: string, licenceId: string, userId: string) {
  if (!(await canManageOrganisation(user, organisationId))) {
    await billingScopeOrThrow(user, organisationId); // 404 for outsiders
    throw forbidden("Only organisation administrators can assign seats.");
  }
  return db.$transaction(async (tx) => {
    // Lock the licence so two administrators cannot both take the last seat.
    const [licence] = await tx.$queryRaw<{ id: string; seat_limit: number; status: string; valid_from: Date; valid_to: Date }[]>`
      SELECT id, seat_limit, status::text AS status, valid_from, valid_to FROM licence
      WHERE id = ${licenceId}::uuid AND organisation_id = ${organisationId}::uuid FOR UPDATE`;
    if (!licence) throw notFound("Licence");
    if (licenceState({ status: licence.status, validFrom: licence.valid_from, validTo: licence.valid_to }) !== "active") {
      throw new ApiError("INVALID_TRANSITION", "Seats can only be assigned on an active licence.");
    }
    const member = await tx.organisationMember.findFirst({ where: { organisationId, userId, isActive: true, user: { status: "active", deletedAt: null } }, select: { id: true } });
    if (!member) throw notFound("Member");
    const held = await tx.licenceSeat.findFirst({ where: { userId, releasedAt: null, licence: { organisationId } }, select: { licence: { select: { name: true } } } });
    if (held) throw new ApiError("CONFLICT", `This person already has a seat on ${held.licence.name}.`);
    const used = await tx.licenceSeat.count({ where: { licenceId, releasedAt: null } });
    if (used >= licence.seat_limit) {
      throw new ApiError("SEAT_LIMIT_REACHED", `All ${licence.seat_limit} seats are in use. Release a seat or ask Talentra to raise the limit.`);
    }
    const seat = await tx.licenceSeat.create({ data: { licenceId, userId }, select: { id: true } });
    await audit({ actor: user, action: "licence.seat_assigned", entityType: "licence", entityId: licenceId, metadata: { userId, organisationId } }, tx);
    return seat;
  });
}

export async function releaseSeat(user: SessionUser, organisationId: string, seatId: string) {
  if (!(await canManageOrganisation(user, organisationId))) {
    await billingScopeOrThrow(user, organisationId);
    throw forbidden("Only organisation administrators can release seats.");
  }
  return db.$transaction(async (tx) => {
    const seat = await tx.licenceSeat.findFirst({ where: { id: seatId, releasedAt: null, licence: { organisationId } }, select: { id: true, licenceId: true, userId: true } });
    if (!seat) throw notFound("Seat");
    await tx.licenceSeat.update({ where: { id: seatId }, data: { releasedAt: new Date() } });
    await audit({ actor: user, action: "licence.seat_released", entityType: "licence", entityId: seat.licenceId, metadata: { userId: seat.userId, organisationId } }, tx);
    return { id: seatId };
  });
}

// -------------------------------------------------------------------------------------- licences
type LicenceInput = { name: string; seatLimit: number; devicesPerUser: number; sessionsPerUser: number; validFrom: Date; validTo: Date };

export async function createLicence(user: SessionUser, organisationId: string, input: LicenceInput) {
  assertBillingAdmin(user);
  const org = await db.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { id: true } });
  if (!org) throw notFound("Organisation");
  if (input.validTo <= input.validFrom) throw new ApiError("VALIDATION_FAILED", "The end date must be after the start date.");
  return db.$transaction(async (tx) => {
    const sub = await currentSubscription(tx, organisationId);
    const row = await tx.licence.create({ data: { ...input, organisationId, subscriptionId: sub?.id ?? null }, select: { id: true } });
    await audit({ actor: user, action: "licence.created", entityType: "licence", entityId: row.id, metadata: { organisationId, seatLimit: input.seatLimit, validTo: input.validTo } }, tx);
    return row;
  });
}

export async function updateLicence(user: SessionUser, licenceId: string, input: Partial<Omit<LicenceInput, "validFrom">> & { status?: "active" | "suspended" }) {
  assertBillingAdmin(user);
  return db.$transaction(async (tx) => {
    const [current] = await tx.$queryRaw<{ id: string; organisation_id: string; valid_from: Date; status: string; seat_limit: number }[]>`
      SELECT id, organisation_id, valid_from, status::text AS status, seat_limit FROM licence WHERE id = ${licenceId}::uuid FOR UPDATE`;
    if (!current) throw notFound("Licence");
    if (input.validTo && input.validTo <= current.valid_from) throw new ApiError("VALIDATION_FAILED", "The end date must be after the start date.");
    if (input.seatLimit !== undefined) {
      const used = await tx.licenceSeat.count({ where: { licenceId, releasedAt: null } });
      if (input.seatLimit < used) throw new ApiError("BAD_REQUEST", `${used} seats are in use. Release seats before lowering the limit below that.`);
    }
    await tx.licence.update({ where: { id: licenceId }, data: input });
    await audit({ actor: user, action: input.status === "suspended" ? "licence.suspended" : input.status === "active" && current.status !== "active" ? "licence.reactivated" : "licence.updated", entityType: "licence", entityId: licenceId, metadata: { organisationId: current.organisation_id, changes: input } }, tx);
    if (input.status && input.status !== current.status) {
      const admins = await tx.organisationMember.findMany({ where: { organisationId: current.organisation_id, isActive: true, memberRole: "account_admin" }, select: { userId: true } });
      await notify(tx, { userIds: admins.map((a) => a.userId), type: "licence.status", title: input.status === "suspended" ? "A licence was suspended" : "A licence was reactivated", body: "See Billing for details.", link: "/app/billing" });
    }
    return { id: licenceId };
  });
}

// ----------------------------------------------------------------------------------------- plans
type PlanInput = { code: string; name: string; audience: "employer" | "consultant" | "candidate"; interval: "monthly" | "quarterly" | "yearly"; price: string; entitlements: { feature: string; quantity: number }[] };

export async function listPlans(user: SessionUser) {
  assertBillingAdmin(user);
  const plans = await db.subscriptionPlan.findMany({
    orderBy: [{ audience: "asc" }, { price: "asc" }],
    select: { id: true, code: true, name: true, audience: true, interval: true, price: true, currencyCode: true, isActive: true, entitlements: { orderBy: { feature: "asc" }, select: { feature: true, quantity: true } }, _count: { select: { subscriptions: { where: { status: { in: ["active", "trialing", "past_due"] } } } } } },
  });
  return plans.map((p) => ({ ...p, price: money(p.price) }));
}

export async function createPlan(user: SessionUser, input: PlanInput) {
  assertBillingAdmin(user);
  return db.$transaction(async (tx) => {
    const plan = await tx.subscriptionPlan.create({
      data: { code: input.code, name: input.name, audience: input.audience, interval: input.interval, price: input.price, currencyCode: "INR", entitlements: { create: input.entitlements } },
      select: { id: true },
    });
    await audit({ actor: user, action: "plan.created", entityType: "subscription_plan", entityId: plan.id, metadata: { code: input.code, price: input.price } }, tx);
    return plan;
  });
}

/** Price changes apply to subscriptions started afterwards; current periods keep their terms. */
export async function updatePlan(user: SessionUser, planId: string, input: Partial<Pick<PlanInput, "name" | "price" | "entitlements">> & { isActive?: boolean }) {
  assertBillingAdmin(user);
  return db.$transaction(async (tx) => {
    const before = await tx.subscriptionPlan.findUnique({ where: { id: planId }, select: { price: true, name: true, isActive: true } });
    if (!before) throw notFound("Plan");
    await tx.subscriptionPlan.update({ where: { id: planId }, data: { name: input.name, price: input.price, isActive: input.isActive } });
    if (input.entitlements) {
      await tx.planEntitlement.deleteMany({ where: { subscriptionPlanId: planId } });
      await tx.planEntitlement.createMany({ data: input.entitlements.map((e) => ({ ...e, subscriptionPlanId: planId })) });
    }
    await audit({ actor: user, action: "plan.updated", entityType: "subscription_plan", entityId: planId, metadata: { from: { price: money(before.price), name: before.name, isActive: before.isActive }, to: input } }, tx);
    return { id: planId };
  });
}

// --------------------------------------------------------------------------------- subscriptions
const AUDIENCE_FOR: Record<string, string | undefined> = { employer: "employer", client: "employer", consultancy: "consultant" };

/** Starts a subscription for an organisation, replacing its current one (which is cancelled). */
export async function startSubscription(user: SessionUser, organisationId: string, input: { planId: string; status: "active" | "trialing"; periodStart: Date; periodEnd: Date }) {
  assertBillingAdmin(user);
  const org = await db.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { type: true } });
  if (!org) throw notFound("Organisation");
  const plan = await db.subscriptionPlan.findUnique({ where: { id: input.planId }, select: { audience: true, isActive: true, name: true } });
  if (!plan || !plan.isActive) throw new ApiError("VALIDATION_FAILED", "Choose an active plan.");
  if (AUDIENCE_FOR[org.type] !== plan.audience) throw new ApiError("VALIDATION_FAILED", `The ${plan.name} plan is not for a ${org.type} organisation.`);
  if (input.periodEnd <= input.periodStart) throw new ApiError("VALIDATION_FAILED", "The period must end after it starts.");
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM organisation WHERE id = ${organisationId}::uuid FOR UPDATE`;
    const previous = await currentSubscription(tx, organisationId);
    if (previous) await tx.subscription.update({ where: { id: previous.id }, data: { status: "cancelled", cancelledAt: new Date(), autoRenew: false } });
    const sub = await tx.subscription.create({
      data: { subscriptionPlanId: input.planId, organisationId, status: input.status, currentPeriodStart: input.periodStart, currentPeriodEnd: input.periodEnd, autoRenew: false },
      select: { id: true },
    });
    await audit({ actor: user, action: "subscription.started", entityType: "subscription", entityId: sub.id, metadata: { organisationId, planId: input.planId, replaced: previous?.id ?? null } }, tx);
    return sub;
  });
}

export async function cancelSubscription(user: SessionUser, subscriptionId: string) {
  assertBillingAdmin(user);
  return db.$transaction(async (tx) => {
    const { count } = await tx.subscription.updateMany({ where: { id: subscriptionId, status: { in: ["active", "trialing", "past_due"] } }, data: { status: "cancelled", cancelledAt: new Date(), autoRenew: false } });
    if (!count) throw notFound("Subscription");
    await audit({ actor: user, action: "subscription.cancelled", entityType: "subscription", entityId: subscriptionId }, tx);
    return { id: subscriptionId };
  });
}

// ---------------------------------------------------------------------------------------- wallet
export const MAX_ENTRY = D("10000000.00"); // ₹1 crore per entry guards against keying mistakes

type LedgerPost = {
  organisationId: string;
  type: "recharge" | "debit" | "refund" | "adjustment";
  reason: "wallet_recharge" | "profile_download" | "outreach_message" | "job_boost" | "refund" | "admin_adjustment";
  amount: Prisma.Decimal; // signed
  idempotencyKey: string;
  paymentOrderId?: string | null;
  note?: string | null;
  createdById?: string | null;
  referenceType?: string | null;
  referenceId?: string | null;
};

/**
 * The only way money moves in a wallet. Locks the wallet row, refuses a negative balance and is
 * idempotent: posting the same key again returns the first entry instead of moving money twice.
 */
export async function postLedgerEntry(tx: Tx, p: LedgerPost) {
  const existing = await tx.walletLedgerEntry.findUnique({ where: { idempotencyKey: p.idempotencyKey }, select: { id: true, balanceAfter: true, wallet: { select: { organisationId: true } } } });
  if (existing) {
    if (existing.wallet.organisationId !== p.organisationId) throw new ApiError("CONFLICT", "This idempotency key was already used.");
    return { id: existing.id, balanceAfter: existing.balanceAfter, replayed: true };
  }
  const wallet = await tx.wallet.upsert({
    where: { organisationId_currencyCode: { organisationId: p.organisationId, currencyCode: "INR" } },
    create: { organisationId: p.organisationId, currencyCode: "INR" },
    update: {},
    select: { id: true },
  });
  const [{ balance }] = await tx.$queryRaw<{ balance: Prisma.Decimal }[]>`SELECT balance FROM wallet WHERE id = ${wallet.id}::uuid FOR UPDATE`;
  const after = D(balance).plus(p.amount);
  if (after.isNegative()) throw new ApiError("INSUFFICIENT_CREDITS", `The wallet holds ₹${D(balance).toFixed(2)}, which is not enough.`);
  const entry = await tx.walletLedgerEntry.create({
    data: {
      walletId: wallet.id, type: p.type, reason: p.reason, amount: p.amount, balanceAfter: after, currencyCode: "INR",
      paymentOrderId: p.paymentOrderId ?? null, note: p.note ?? null, createdById: p.createdById ?? null,
      referenceType: p.referenceType ?? null, referenceId: p.referenceId ?? null, idempotencyKey: p.idempotencyKey,
    },
    select: { id: true },
  });
  await tx.wallet.update({ where: { id: wallet.id }, data: { balance: after } });
  return { id: entry.id, balanceAfter: after, replayed: false };
}

export async function adjustWallet(user: SessionUser, organisationId: string, input: { amount: string; note: string; idempotencyKey: string }) {
  assertBillingAdmin(user);
  const amount = D(input.amount);
  if (amount.isZero() || amount.abs().greaterThan(MAX_ENTRY)) throw new ApiError("VALIDATION_FAILED", "Enter a non-zero amount up to ₹1,00,00,000.");
  if (!(await db.organisation.findFirst({ where: { id: organisationId, deletedAt: null }, select: { id: true } }))) throw notFound("Organisation");
  return db.$transaction(async (tx) => {
    const r = await postLedgerEntry(tx, { organisationId, type: "adjustment", reason: "admin_adjustment", amount, note: input.note, createdById: user.id, idempotencyKey: `adj:${input.idempotencyKey}` });
    if (!r.replayed) await audit({ actor: user, action: "wallet.adjusted", entityType: "wallet_ledger_entry", entityId: r.id, metadata: { organisationId, amount: amount.toFixed(2), note: input.note } }, tx);
    return { id: r.id, balance: r.balanceAfter.toFixed(2), replayed: r.replayed };
  });
}

/** Records money received outside the platform (e.g. a bank transfer) and credits the wallet. */
export async function recordManualPayment(user: SessionUser, organisationId: string, input: { amount: string; reference: string; note?: string | null; idempotencyKey: string }) {
  assertBillingAdmin(user);
  const amount = D(input.amount);
  if (!amount.isPositive() || amount.greaterThan(MAX_ENTRY)) throw new ApiError("VALIDATION_FAILED", "Enter an amount above zero, up to ₹1,00,00,000.");
  const payer = await db.organisationMember.findFirst({ where: { organisationId, isActive: true, memberRole: "account_admin" }, orderBy: { joinedAt: "asc" }, select: { userId: true } });
  if (!payer) throw new ApiError("BAD_REQUEST", "The organisation has no administrator to record the payment against.");
  const orderRef = `manual:${input.idempotencyKey}`;
  return db.$transaction(async (tx) => {
    const existing = await tx.paymentOrder.findUnique({ where: { providerOrderRef: orderRef }, select: { id: true } });
    if (existing) return { paymentOrderId: existing.id, replayed: true };
    const sub = await currentSubscription(tx, organisationId);
    const order = await tx.paymentOrder.create({
      data: {
        userId: payer.userId, subscriptionId: sub?.id ?? null, purpose: "wallet_recharge", amount, currencyCode: "INR", status: "succeeded",
        provider: "manual", providerOrderRef: orderRef, providerPaymentRef: input.reference, recordedById: user.id,
      },
      select: { id: true },
    });
    const entry = await postLedgerEntry(tx, { organisationId, type: "recharge", reason: "wallet_recharge", amount, paymentOrderId: order.id, note: input.note ?? null, createdById: user.id, idempotencyKey: `pay:${order.id}` });
    // The bank reference identifies a payment, not a person; it is kept on the order and in the audit.
    await audit({ actor: user, action: "payment.recorded", entityType: "payment_order", entityId: order.id, metadata: { organisationId, amount: amount.toFixed(2), reference: input.reference } }, tx);
    const admins = await tx.organisationMember.findMany({ where: { organisationId, isActive: true, memberRole: "account_admin" }, select: { userId: true } });
    await notify(tx, { userIds: admins.map((a) => a.userId), type: "wallet.credited", title: `₹${amount.toFixed(2)} added to your wallet`, body: `Payment reference ${input.reference}.`, link: "/app/billing" });
    return { paymentOrderId: order.id, balance: entry.balanceAfter.toFixed(2), replayed: false };
  });
}
