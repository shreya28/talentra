import { describe, expect, it } from "vitest";
import { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import { hashPassword } from "@/lib/auth/password";
import type { SessionUser } from "@/lib/auth/session";
import { manualPaymentSchema, planCreateSchema } from "@/lib/validation/billing";
import { acceptInvitation, inviteMember } from "@/server/organisations";
import {
  adjustWallet,
  assignSeat,
  billingOverview,
  createLicence,
  createPlan,
  listPlans,
  postLedgerEntry,
  recordManualPayment,
  releaseSeat,
  startSubscription,
  updateLicence,
  updatePlan,
  walletLedger,
} from "@/server/billing";
import { asUser, expectApiError, uniqueEmail } from "./helpers";

const PASSWORD = "Sample-Passw0rd";
const DAY = 86_400_000;
const key = () => `k${Date.now()}${Math.random().toString(36).slice(2, 10)}`;

async function freshOrganisation() {
  const role = await db.role.findUniqueOrThrow({ where: { code: "employer" } });
  const org = await db.organisation.create({ data: { type: "employer", name: "Billing Sample", slug: `bill-${key()}` } });
  const owner = await db.userAccount.create({ data: { email: uniqueEmail("billowner"), fullName: "Billing Owner", passwordHash: await hashPassword(PASSWORD), roleId: role.id } });
  await db.organisationMember.create({ data: { organisationId: org.id, userId: owner.id, memberRole: "account_admin" } });
  return { org, admin: await asUser(owner.email) };
}

async function addMember(admin: SessionUser, organisationId: string, memberRole: "recruiter" | "employer") {
  const email = uniqueEmail(memberRole);
  const inv = await inviteMember(admin, organisationId, { email, memberRole });
  await acceptInvitation(inv.path.split("/").pop()!, { mode: "new", fullName: `Sample ${memberRole}`, password: PASSWORD, acceptTerms: true }, null, null);
  return asUser(email);
}

const superAdmin = () => asUser("superadmin@demo.talentra.test");

async function licenceFor(organisationId: string, seatLimit: number, from = new Date(Date.now() - DAY), to = new Date(Date.now() + 30 * DAY)) {
  return createLicence(await superAdmin(), organisationId, { name: "Test licence", seatLimit, devicesPerUser: 3, sessionsPerUser: 5, validFrom: from, validTo: to });
}

describe("billing scope", () => {
  it("is for organisation administrators and super administrators only", async () => {
    const { org, admin } = await freshOrganisation();
    expect((await billingOverview(admin, org.id)).canManageSeats).toBe(true);
    const manager = await addMember(admin, org.id, "employer");
    await expectApiError(billingOverview(manager, org.id), "FORBIDDEN");
    expect(await db.auditLog.count({ where: { actorId: manager.id, action: "billing.access_denied" } })).toBe(1);
    await expectApiError(billingOverview(await asUser("employer@demo.talentra.test"), org.id), "NOT_FOUND");
    await expectApiError(walletLedger(manager, org.id, 1), "FORBIDDEN");
    const sa = await billingOverview(await superAdmin(), org.id);
    expect(sa.canAdminister).toBe(true);
    expect(sa.onlinePayments).toBe(false);
    // Platform admins (not super) do not manage money.
    await expectApiError(adjustWallet(await asUser("admin@demo.talentra.test"), org.id, { amount: "100", note: "Not allowed", idempotencyKey: key() }), "FORBIDDEN");
  });
});

describe("licences and seats", () => {
  it("keeps seats within the limit, one per person, on active licences only", async () => {
    const { org, admin } = await freshOrganisation();
    const r1 = await addMember(admin, org.id, "recruiter");
    const r2 = await addMember(admin, org.id, "recruiter");
    const lic = await licenceFor(org.id, 2);
    await assignSeat(admin, org.id, lic.id, admin.id);
    await expectApiError(assignSeat(admin, org.id, lic.id, admin.id), "CONFLICT");
    const seat = await assignSeat(admin, org.id, lic.id, r1.id);
    await expectApiError(assignSeat(admin, org.id, lic.id, r2.id), "SEAT_LIMIT_REACHED");
    await releaseSeat(admin, org.id, seat.id);
    await assignSeat(admin, org.id, lic.id, r2.id);

    const outsider = await asUser("recruiter@demo.talentra.test");
    await expectApiError(assignSeat(admin, org.id, lic.id, outsider.id), "NOT_FOUND");
    await expectApiError(assignSeat(r1, org.id, lic.id, r1.id), "FORBIDDEN");

    const expired = await licenceFor(org.id, 5, new Date(Date.now() - 10 * DAY), new Date(Date.now() - DAY));
    await expectApiError(assignSeat(admin, org.id, expired.id, r1.id), "INVALID_TRANSITION");
    const overview = await billingOverview(admin, org.id);
    expect(overview.licences.find((l) => l.id === expired.id)?.state).toBe("expired");
    expect(overview.subscription).toBeNull();
    expect(overview.unseatedMembers.map((m) => m.id)).toEqual([r1.id]);
  });

  it("gives the last seat to exactly one of two simultaneous requests", async () => {
    const { org, admin } = await freshOrganisation();
    const a = await addMember(admin, org.id, "recruiter");
    const b = await addMember(admin, org.id, "recruiter");
    const lic = await licenceFor(org.id, 1);
    const results = await Promise.allSettled([assignSeat(admin, org.id, lic.id, a.id), assignSeat(admin, org.id, lic.id, b.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(await db.licenceSeat.count({ where: { licenceId: lic.id, releasedAt: null } })).toBe(1);
  });

  it("only super administrators change licences, never below the seats in use", async () => {
    const { org, admin } = await freshOrganisation();
    const r1 = await addMember(admin, org.id, "recruiter");
    const lic = await licenceFor(org.id, 3);
    await assignSeat(admin, org.id, lic.id, admin.id);
    await assignSeat(admin, org.id, lic.id, r1.id);
    await expectApiError(updateLicence(admin, lic.id, { seatLimit: 10 }), "FORBIDDEN");
    await expectApiError(createLicence(await asUser("admin@demo.talentra.test"), org.id, { name: "x", seatLimit: 1, devicesPerUser: 1, sessionsPerUser: 1, validFrom: new Date(), validTo: new Date(Date.now() + DAY) }), "FORBIDDEN");
    await expectApiError(updateLicence(await superAdmin(), lic.id, { seatLimit: 1 }), "BAD_REQUEST");
    await updateLicence(await superAdmin(), lic.id, { status: "suspended" });
    expect(await db.notification.count({ where: { userId: admin.id, type: "licence.status" } })).toBe(1);
    expect((await billingOverview(admin, org.id)).licences[0].state).toBe("suspended");
  });
});

describe("plans and subscriptions", () => {
  it("validates plans, audits price changes and keeps codes unique", async () => {
    expect(planCreateSchema.safeParse({ code: "Bad Code", name: "x", audience: "employer", interval: "monthly", price: "1", entitlements: [] }).success).toBe(false);
    expect(planCreateSchema.safeParse({ code: "ok_code", name: "Plan", audience: "employer", interval: "monthly", price: "10.999", entitlements: [] }).success).toBe(false);
    const sa = await superAdmin();
    const code = `test_${key().toLowerCase()}`.slice(0, 40);
    const plan = await createPlan(sa, { code, name: "Test plan", audience: "employer", interval: "monthly", price: "1000.00", entitlements: [{ feature: "job_posts", quantity: 2 }, { feature: "seats", quantity: 3 }] });
    await expect(createPlan(sa, { code, name: "Copy", audience: "employer", interval: "monthly", price: "1", entitlements: [] })).rejects.toBeTruthy();
    await updatePlan(sa, plan.id, { price: "1200.00" });
    const logged = await db.auditLog.findFirstOrThrow({ where: { entityId: plan.id, action: "plan.updated" } });
    expect(logged.metadata).toMatchObject({ from: { price: "1000.00" }, to: { price: "1200.00" } });
    expect((await listPlans(sa)).find((p) => p.id === plan.id)?.price).toBe("1200.00");
    await expectApiError(listPlans(await asUser("admin@demo.talentra.test")), "FORBIDDEN");
    await updatePlan(sa, plan.id, { isActive: false });
  });

  it("starts a subscription for the right audience, replaces the current one and counts usage", async () => {
    const { org, admin } = await freshOrganisation();
    const sa = await superAdmin();
    const employerPlan = await db.subscriptionPlan.findUniqueOrThrow({ where: { code: "employer_starter" } });
    const consultantPlan = await db.subscriptionPlan.findUniqueOrThrow({ where: { code: "consultant_pro" } });
    const start = new Date(Date.now() - DAY);
    const end = new Date(Date.now() + 29 * DAY);
    await expectApiError(startSubscription(sa, org.id, { planId: consultantPlan.id, status: "active", periodStart: start, periodEnd: end }), "VALIDATION_FAILED");
    const first = await startSubscription(sa, org.id, { planId: employerPlan.id, status: "trialing", periodStart: start, periodEnd: end });
    const second = await startSubscription(sa, org.id, { planId: employerPlan.id, status: "active", periodStart: start, periodEnd: end });
    expect((await db.subscription.findUniqueOrThrow({ where: { id: first.id } })).status).toBe("cancelled");

    await db.jobRequirement.create({
      data: {
        organisationId: org.id, createdById: admin.id, title: "Counted job", slug: `bill-job-${key()}`, description: "Counts towards job posts.",
        employmentTypeId: (await db.employmentType.findFirstOrThrow()).id, workTypeId: (await db.workType.findFirstOrThrow()).id,
      },
    });
    const overview = await billingOverview(admin, org.id);
    expect(overview.subscription?.id).toBe(second.id);
    const jobPosts = overview.subscription?.entitlements.find((e) => e.feature === "job_posts");
    expect(jobPosts).toMatchObject({ quantity: 3, used: 1 });
  });
});

describe("wallet", () => {
  it("records a manual payment once, credits the wallet and names who recorded it", async () => {
    const { org, admin } = await freshOrganisation();
    const sa = await superAdmin();
    expect(manualPaymentSchema.safeParse({ amount: "-5", reference: "UTR123456", idempotencyKey: key() }).success).toBe(false);
    const k = key();
    const first = await recordManualPayment(sa, org.id, { amount: "25000.00", reference: "UTR-SAMPLE-0001", idempotencyKey: k });
    const again = await recordManualPayment(sa, org.id, { amount: "25000.00", reference: "UTR-SAMPLE-0001", idempotencyKey: k });
    expect(again).toMatchObject({ paymentOrderId: first.paymentOrderId, replayed: true });
    const order = await db.paymentOrder.findUniqueOrThrow({ where: { id: first.paymentOrderId } });
    expect(order).toMatchObject({ provider: "manual", status: "succeeded", recordedById: sa.id });
    const overview = await billingOverview(admin, org.id);
    expect(overview.wallet.balance).toBe("25000.00");
    expect(overview.payments).toHaveLength(1);
    expect(await db.notification.count({ where: { userId: admin.id, type: "wallet.credited" } })).toBe(1);
  });

  it("never lets the balance go negative, even under simultaneous debits", async () => {
    const { org } = await freshOrganisation();
    const sa = await superAdmin();
    await adjustWallet(sa, org.id, { amount: "100.00", note: "Opening credit for the test", idempotencyKey: key() });
    await expectApiError(adjustWallet(sa, org.id, { amount: "-100.01", note: "Too much", idempotencyKey: key() }), "INSUFFICIENT_CREDITS");
    const debit = () => db.$transaction((tx) => postLedgerEntry(tx, { organisationId: org.id, type: "debit", reason: "profile_download", amount: new Prisma.Decimal("-60.00"), idempotencyKey: key() }));
    const results = await Promise.allSettled([debit(), debit(), debit()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const wallet = await db.wallet.findFirstOrThrow({ where: { organisationId: org.id } });
    expect(wallet.balance.toFixed(2)).toBe("40.00");
    const ledger = await walletLedger(sa, org.id, 1);
    expect(ledger.rows.map((r) => r.balanceAfter)).toEqual(["40.00", "100.00"]);
  });

  it("keeps entries append-only and requires a reason for adjustments at the database", async () => {
    const { org } = await freshOrganisation();
    const sa = await superAdmin();
    const r = await adjustWallet(sa, org.id, { amount: "50", note: "Goodwill credit", idempotencyKey: key() });
    await expect(db.walletLedgerEntry.update({ where: { id: r.id }, data: { note: "rewritten" } })).rejects.toThrow(/append-only/);
    await expect(
      db.$transaction((tx) => postLedgerEntry(tx, { organisationId: org.id, type: "adjustment", reason: "admin_adjustment", amount: new Prisma.Decimal("1"), idempotencyKey: key() })),
    ).rejects.toThrow(/wallet_ledger_adjustment_explained_chk/);
    await expect(
      db.paymentOrder.create({ data: { userId: sa.id, purpose: "wallet_recharge", amount: "1", currencyCode: "INR", status: "succeeded", provider: "manual" } }),
    ).rejects.toThrow(/payment_order_manual_recorded_chk/);
  });
});
