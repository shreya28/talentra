/**
 * Talentra seed — repeatable and non-destructive.
 *  • Reference data (roles, permissions, geography, skills, …) is upserted every run.
 *  • Synthetic demo data is created once; if the demo super admin exists, it is skipped.
 * All people, companies and institutions are fictional. Demo emails use the reserved .test TLD.
 * The demo password is read from DEMO_PASSWORD (never hard-coded). Refuses to run in production.
 */
import "dotenv/config";
import { PrismaPg } from "@prisma/adapter-pg";
import { hash } from "@node-rs/argon2";
import { PrismaClient, Prisma } from "../src/generated/prisma/client";
import type { ApplicationStatus, RoleCode } from "../src/generated/prisma/enums";
import { PERMISSIONS, ROLE_PERMISSIONS, ROLE_LABELS, type Role } from "../src/lib/auth/permissions";
import { PROFILE_SCORE_SELECT, scoreProfile } from "../src/lib/profile-score";
import { SAMPLE_ASSESSMENTS } from "../src/lib/assessments/catalogue";

if (process.env.NODE_ENV === "production") throw new Error("Refusing to seed demo data in production.");
const DEMO_PASSWORD = process.env.DEMO_PASSWORD;
if (!DEMO_PASSWORD || DEMO_PASSWORD.length < 10) throw new Error("Set DEMO_PASSWORD (10+ chars) in .env before seeding.");
// Optional, for a public demo copy: the two administrator accounts get this password instead, so
// sharing the demo password with visitors never hands out administrator access.
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || undefined;
if (ADMIN_PASSWORD && (ADMIN_PASSWORD.length < 12 || ADMIN_PASSWORD === DEMO_PASSWORD)) throw new Error("ADMIN_PASSWORD must be 12+ chars and differ from DEMO_PASSWORD.");

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) });

// Deterministic PRNG so every fresh seed produces the same demo world.
let s = 20261208;
const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
const pick = <T>(a: readonly T[]) => a[Math.floor(rand() * a.length)]!;
const int = (min: number, max: number) => Math.floor(rand() * (max - min + 1)) + min;
const sample = <T>(a: readonly T[], n: number) => [...a].sort(() => rand() - 0.5).slice(0, n);
const daysAgo = (d: number) => new Date(Date.now() - d * 86400_000 - int(0, 86399) * 1000);
const slug = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// ─────────────────────────── Reference data ───────────────────────────

const STATES: Record<string, { code: string; cities: string[] }> = {
  "Tamil Nadu": { code: "TN", cities: ["Chennai", "Coimbatore", "Madurai", "Tiruchirappalli"] },
  Karnataka: { code: "KA", cities: ["Bengaluru", "Mysuru", "Mangaluru"] },
  Maharashtra: { code: "MH", cities: ["Mumbai", "Pune", "Nagpur"] },
  Telangana: { code: "TG", cities: ["Hyderabad", "Warangal"] },
  Delhi: { code: "DL", cities: ["New Delhi"] },
  Kerala: { code: "KL", cities: ["Kochi", "Thiruvananthapuram"] },
  "West Bengal": { code: "WB", cities: ["Kolkata"] },
  Gujarat: { code: "GJ", cities: ["Ahmedabad", "Vadodara"] },
};

const SKILLS: [string, string][] = [
  ["TypeScript", "Engineering"], ["JavaScript", "Engineering"], ["React", "Engineering"], ["Next.js", "Engineering"], ["Node.js", "Engineering"],
  ["Python", "Engineering"], ["Java", "Engineering"], ["Spring Boot", "Engineering"], ["Go", "Engineering"], ["PostgreSQL", "Engineering"],
  ["AWS", "Cloud"], ["Azure", "Cloud"], ["Docker", "Cloud"], ["Kubernetes", "Cloud"], ["Terraform", "Cloud"],
  ["Machine Learning", "Data"], ["SQL", "Data"], ["Power BI", "Data"], ["Tableau", "Data"], ["Data Analysis", "Data"],
  ["Figma", "Design"], ["UX Research", "Design"], ["Product Management", "Product"], ["Agile", "Product"],
  ["Digital Marketing", "Marketing"], ["SEO", "Marketing"], ["Content Writing", "Marketing"],
  ["Sales", "Business"], ["Account Management", "Business"], ["Financial Analysis", "Finance"], ["Tally", "Finance"], ["GST Compliance", "Finance"],
  ["Recruitment", "People"], ["Payroll", "People"], ["Customer Support", "Operations"], ["Supply Chain", "Operations"],
  ["Manual Testing", "Quality"], ["Selenium", "Quality"], ["Cyber Security", "Security"], ["Communication", "Core"],
];

const QUALIFICATIONS: [string, number][] = [
  ["Higher Secondary (12th)", 10], ["Diploma", 20], ["B.E. / B.Tech", 30], ["B.Sc", 30], ["B.Com", 30], ["BBA", 30], ["BCA", 30],
  ["M.E. / M.Tech", 40], ["MBA", 40], ["MCA", 40], ["M.Sc", 40], ["Ph.D", 60],
];

const INDUSTRIES = ["Information Technology", "Financial Services", "Healthcare", "Manufacturing", "Retail & E-commerce", "Education", "Logistics", "Consulting", "Telecommunications", "Automotive"];
const JOB_ROLES: [string, string][] = [
  ["Software Engineer", "Engineering"], ["Senior Software Engineer", "Engineering"], ["Frontend Engineer", "Engineering"], ["Backend Engineer", "Engineering"],
  ["DevOps Engineer", "Engineering"], ["QA Engineer", "Engineering"], ["Data Analyst", "Data"], ["Data Scientist", "Data"], ["Product Manager", "Product"],
  ["UX Designer", "Design"], ["Business Development Executive", "Sales"], ["Account Manager", "Sales"], ["Financial Analyst", "Finance"],
  ["Accountant", "Finance"], ["HR Executive", "People"], ["Talent Acquisition Specialist", "People"], ["Customer Success Manager", "Operations"],
  ["Operations Executive", "Operations"], ["Digital Marketing Executive", "Marketing"], ["Security Analyst", "Security"],
];
const EMPLOYMENT_TYPES: [string, string][] = [["full_time", "Full-time"], ["part_time", "Part-time"], ["contract", "Contract"], ["internship", "Internship"], ["temporary", "Temporary"]];
const WORK_TYPES: [string, string][] = [["onsite", "On-site"], ["hybrid", "Hybrid"], ["remote", "Remote"]];
const LANGUAGES: [string, string, string, boolean][] = [
  ["en", "English", "English", true], ["ta", "Tamil", "தமிழ்", true], ["hi", "Hindi", "हिन्दी", true], ["te", "Telugu", "తెలుగు", false],
  ["kn", "Kannada", "ಕನ್ನಡ", false], ["ml", "Malayalam", "മലയാളം", false], ["mr", "Marathi", "मराठी", false], ["bn", "Bengali", "বাংলা", false],
];

async function seedReference() {
  // Roles & permissions mirror src/lib/auth/permissions.ts
  for (const [code, description] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({ where: { code }, update: { description }, create: { code, description } });
  }
  const perms = new Map((await db.permission.findMany()).map((p) => [p.code, p.id]));
  for (const code of Object.keys(ROLE_PERMISSIONS) as Role[]) {
    const role = await db.role.upsert({ where: { code }, update: { name: ROLE_LABELS[code] }, create: { code, name: ROLE_LABELS[code] } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({ data: ROLE_PERMISSIONS[code].map((p) => ({ roleId: role.id, permissionId: perms.get(p)! })) });
  }

  const india = await db.country.upsert({
    where: { isoCode: "IN" }, update: {}, create: { isoCode: "IN", name: "India", phoneCode: "+91", currencyCode: "INR" },
  });
  for (const [iso, name, phone, cur] of [["AE", "United Arab Emirates", "+971", "AED"], ["SG", "Singapore", "+65", "SGD"], ["GB", "United Kingdom", "+44", "GBP"], ["US", "United States", "+1", "USD"]] as const) {
    await db.country.upsert({ where: { isoCode: iso }, update: {}, create: { isoCode: iso, name, phoneCode: phone, currencyCode: cur } });
  }
  for (const [name, { code, cities }] of Object.entries(STATES)) {
    const st = await db.state.upsert({ where: { countryId_code: { countryId: india.id, code } }, update: { name }, create: { countryId: india.id, code, name } });
    for (const c of cities) await db.city.upsert({ where: { stateId_name: { stateId: st.id, name: c } }, update: {}, create: { stateId: st.id, name: c } });
  }

  for (const [name, category] of SKILLS) await db.skill.upsert({ where: { slug: slug(name) }, update: { name, category }, create: { name, slug: slug(name), category } });
  for (const [name, level] of QUALIFICATIONS) await db.qualification.upsert({ where: { slug: slug(name) }, update: { level }, create: { name, slug: slug(name), level } });
  for (const name of INDUSTRIES) await db.industry.upsert({ where: { slug: slug(name) }, update: {}, create: { name, slug: slug(name) } });
  for (const [name, family] of JOB_ROLES) await db.jobRole.upsert({ where: { slug: slug(name) }, update: { family }, create: { name, slug: slug(name), family } });
  for (const [code, name] of EMPLOYMENT_TYPES) await db.employmentType.upsert({ where: { code }, update: { name }, create: { code, name } });
  for (const [code, name] of WORK_TYPES) await db.workType.upsert({ where: { code }, update: { name }, create: { code, name } });
  for (const [isoCode, name, nativeName, isUiLocale] of LANGUAGES) {
    await db.language.upsert({ where: { isoCode }, update: { name, nativeName, isUiLocale }, create: { isoCode, name, nativeName, isUiLocale } });
  }

  const refs: [string, string, string][] = [
    ["notice_period", "immediate", "Immediate"], ["notice_period", "15_days", "15 days"], ["notice_period", "30_days", "30 days"], ["notice_period", "60_days", "60 days"], ["notice_period", "90_days", "90 days"],
    ["ticket_category", "account", "Account & login"], ["ticket_category", "billing", "Billing & payments"], ["ticket_category", "jobs", "Jobs & applications"], ["ticket_category", "privacy", "Privacy & data"],
    ["company_size", "1_10", "1–10"], ["company_size", "11_50", "11–50"], ["company_size", "51_200", "51–200"], ["company_size", "201_1000", "201–1,000"], ["company_size", "1000_plus", "1,000+"],
  ];
  for (const [i, [category, code, label]] of refs.entries()) {
    await db.referenceCode.upsert({ where: { category_code: { category, code } }, update: { label, sortOrder: i }, create: { category, code, label, sortOrder: i } });
  }

  const en = await db.language.findUniqueOrThrow({ where: { isoCode: "en" } });
  const ta = await db.language.findUniqueOrThrow({ where: { isoCode: "ta" } });
  for (const [key, enV, taV] of [["nav.find_jobs", "Find jobs", "வேலைகளைத் தேடு"], ["nav.applications", "Applications", "விண்ணப்பங்கள்"], ["action.apply", "Apply now", "இப்போதே விண்ணப்பி"]] as const) {
    const k = await db.translationKey.upsert({ where: { key }, update: {}, create: { key } });
    await db.translation.upsert({ where: { translationKeyId_languageId: { translationKeyId: k.id, languageId: en.id } }, update: { value: enV }, create: { translationKeyId: k.id, languageId: en.id, value: enV } });
    await db.translation.upsert({ where: { translationKeyId_languageId: { translationKeyId: k.id, languageId: ta.id } }, update: { value: taV }, create: { translationKeyId: k.id, languageId: ta.id, value: taV } });
  }

  for (const [code, name, description] of [["classic", "Classic", "Single-column, ATS-friendly"], ["modern", "Modern", "Two-column with skills sidebar"], ["compact", "Compact", "One page for early-career profiles"]]) {
    await db.resumeTemplate.upsert({ where: { code }, update: {}, create: { code, name, description } });
  }

  // Plans are illustrative demo values, not commercial pricing.
  const plans = [
    { code: "employer_starter", name: "Starter", audience: "employer", interval: "monthly", price: "4999.00", ent: { job_posts: 3, profile_downloads: 25, seats: 2 } },
    { code: "employer_growth", name: "Growth", audience: "employer", interval: "monthly", price: "14999.00", ent: { job_posts: 15, profile_downloads: 150, seats: 10 } },
    { code: "employer_enterprise", name: "Enterprise", audience: "employer", interval: "yearly", price: "499999.00", ent: { job_posts: -1, profile_downloads: 2000, seats: 100 } },
    { code: "consultant_pro", name: "Consultant Pro", audience: "consultant", interval: "monthly", price: "2999.00", ent: { outreach_messages: 500 } },
  ] as const;
  for (const p of plans) {
    const plan = await db.subscriptionPlan.upsert({
      where: { code: p.code }, update: { name: p.name, price: p.price },
      create: { code: p.code, name: p.name, audience: p.audience, interval: p.interval, price: p.price, currencyCode: "INR" },
    });
    for (const [feature, quantity] of Object.entries(p.ent)) {
      await db.planEntitlement.upsert({ where: { subscriptionPlanId_feature: { subscriptionPlanId: plan.id, feature } }, update: { quantity }, create: { subscriptionPlanId: plan.id, feature, quantity } });
    }
  }

  // Sample assessments (matched by title; their content is refreshed on every seed).
  for (const a of SAMPLE_ASSESSMENTS) {
    const data = { skillArea: a.skillArea, description: a.description, durationMin: a.durationMin, maxScore: 100, questions: a.questions };
    const existing = await db.assessment.findFirst({ where: { title: a.title }, select: { id: true } });
    if (existing) await db.assessment.update({ where: { id: existing.id }, data });
    else await db.assessment.create({ data: { title: a.title, ...data } });
  }
}

// ─────────────────────────── Demo world ───────────────────────────

const FIRST = ["Aarav", "Priya", "Karthik", "Divya", "Arjun", "Meera", "Rahul", "Ananya", "Vikram", "Lakshmi", "Siddharth", "Kavya", "Rohan", "Nithya", "Aditya", "Sneha", "Harish", "Pooja", "Manoj", "Deepika", "Sanjay", "Ishita", "Gautham", "Revathi", "Nikhil", "Swathi", "Pranav", "Aishwarya", "Varun", "Janani", "Kiran", "Shalini", "Bharath", "Keerthana", "Abhishek", "Fathima", "Joseph", "Ayesha", "Rajesh", "Sowmya"];
const LAST = ["Iyer", "Sharma", "Raman", "Krishnan", "Nair", "Reddy", "Patel", "Subramanian", "Menon", "Gupta", "Pillai", "Rao", "Das", "Venkatesh", "Shetty", "Mehta", "Joshi", "Natarajan", "Khan", "Fernandes", "Chandran", "Bose", "Kulkarni", "Srinivasan"];

const ORGS = [
  { name: "Northwind Analytics", industry: "Information Technology", size: "201_1000", city: "Chennai" },
  { name: "Kaveri Fintech Labs", industry: "Financial Services", size: "51_200", city: "Bengaluru" },
  { name: "Meridian Health Systems", industry: "Healthcare", size: "1000_plus", city: "Hyderabad" },
  { name: "Bluepeak Logistics", industry: "Logistics", size: "201_1000", city: "Mumbai" },
  { name: "Saffron Retail Co.", industry: "Retail & E-commerce", size: "1000_plus", city: "Pune" },
  { name: "Ironleaf Manufacturing", industry: "Manufacturing", size: "201_1000", city: "Coimbatore" },
];

async function seedDemo() {
  const superEmail = "superadmin@demo.talentra.test";
  if (await db.userAccount.findUnique({ where: { email: superEmail } })) {
    console.log("• Demo data already present — skipping (reference data was refreshed).");
    return;
  }
  const passwordHash = await hash(DEMO_PASSWORD!, { memoryCost: 19456, timeCost: 2, parallelism: 1 });
  const adminHash = ADMIN_PASSWORD ? await hash(ADMIN_PASSWORD, { memoryCost: 19456, timeCost: 2, parallelism: 1 }) : passwordHash;
  const roles = new Map((await db.role.findMany()).map((r) => [r.code, r.id]));
  const cities = await db.city.findMany();
  const cityByName = new Map(cities.map((c) => [c.name, c.id]));
  const skills = await db.skill.findMany();
  const quals = await db.qualification.findMany();
  const industries = new Map((await db.industry.findMany()).map((i) => [i.name, i.id]));
  const jobRoles = await db.jobRole.findMany();
  const empTypes = await db.employmentType.findMany();
  const workTypes = await db.workType.findMany();
  const english = await db.language.findUniqueOrThrow({ where: { isoCode: "en" } });
  const tamil = await db.language.findUniqueOrThrow({ where: { isoCode: "ta" } });
  const fullTime = empTypes.find((e) => e.code === "full_time")!;

  const mkUser = (email: string, fullName: string, role: RoleCode, createdAt = daysAgo(int(60, 200))) =>
    db.userAccount.create({ data: { email, fullName, passwordHash: role === "admin" || role === "super_admin" ? adminHash : passwordHash, roleId: roles.get(role)!, emailVerifiedAt: createdAt, createdAt, notificationPreference: { create: {} } } });

  const superAdmin = await mkUser(superEmail, "Sana Rahman", "super_admin");
  await mkUser("admin@demo.talentra.test", "Ravi Shankar", "admin");

  // Institution + placement officer
  const institution = await db.organisation.create({
    data: { type: "institution", name: "Coromandel Institute of Technology", slug: "coromandel-institute-of-technology", industryId: industries.get("Education"), verificationStatus: "verified",
      locations: { create: { label: "Main campus", cityId: cityByName.get("Chennai")!, isHeadquarters: true } } },
  });
  const tpo = await mkUser("tpo@demo.talentra.test", "Dr. Meenakshi Sundaram", "placement_officer");
  await db.organisationMember.create({ data: { organisationId: institution.id, userId: tpo.id, memberRole: "placement_officer", title: "Training & Placement Officer" } });

  // Consultancy + consultants
  const consultancy = await db.organisation.create({ data: { type: "consultancy", name: "Talentbridge Search Partners", slug: "talentbridge-search-partners", industryId: industries.get("Consulting"), verificationStatus: "verified" } });
  const consultants = [];
  for (const [i, name] of ["Farhan Qureshi", "Nandini Rao"].entries()) {
    const u = await mkUser(i === 0 ? "consultant@demo.talentra.test" : `consultant${i + 1}@demo.talentra.test`, name, "consultant");
    await db.organisationMember.create({ data: { organisationId: consultancy.id, userId: u.id, memberRole: "consultant" } });
    consultants.push(u);
  }

  // Employers, account admins, recruiters
  const orgs: { id: string; name: string; employerId: string; recruiterIds: string[] }[] = [];
  for (const [i, o] of ORGS.entries()) {
    const org = await db.organisation.create({
      data: {
        type: "employer", name: o.name, slug: slug(o.name), industryId: industries.get(o.industry), sizeBand: o.size, verificationStatus: i < 4 ? "verified" : "pending",
        website: `https://${slug(o.name)}.example`, description: `${o.name} is a fictional ${o.industry.toLowerCase()} company used for demonstration.`,
        locations: { create: { label: "Head office", cityId: cityByName.get(o.city)!, isHeadquarters: true } },
      },
    });
    const employer = await mkUser(i === 0 ? "employer@demo.talentra.test" : `employer${i + 1}@demo.talentra.test`, `${pick(FIRST)} ${pick(LAST)}`, "employer");
    await db.organisationMember.create({ data: { organisationId: org.id, userId: employer.id, memberRole: "account_admin", title: "Head of Talent" } });
    const recruiterIds: string[] = [];
    for (let r = 0; r < 2; r++) {
      const email = i === 0 && r === 0 ? "recruiter@demo.talentra.test" : `recruiter${i + 1}-${r + 1}@demo.talentra.test`;
      const rec = await mkUser(email, `${pick(FIRST)} ${pick(LAST)}`, "recruiter");
      await db.organisationMember.create({ data: { organisationId: org.id, userId: rec.id, memberRole: "recruiter", title: "Talent Acquisition Partner" } });
      recruiterIds.push(rec.id);
    }
    // Licence for the org (module 7) and wallet (module 9)
    const plan = await db.subscriptionPlan.findUniqueOrThrow({ where: { code: i < 2 ? "employer_growth" : "employer_starter" } });
    const sub = await db.subscription.create({
      data: { subscriptionPlanId: plan.id, organisationId: org.id, status: "active", currentPeriodStart: daysAgo(20), currentPeriodEnd: new Date(Date.now() + 10 * 86400_000) },
    });
    const lic = await db.licence.create({
      data: { organisationId: org.id, subscriptionId: sub.id, name: `${plan.name} licence`, seatLimit: i < 2 ? 10 : 3, devicesPerUser: 3, sessionsPerUser: 5, validFrom: daysAgo(20), validTo: new Date(Date.now() + 345 * 86400_000) },
    });
    await db.licenceSeat.createMany({ data: [employer.id, ...recruiterIds].map((userId) => ({ licenceId: lic.id, userId })) });
    const order = await db.paymentOrder.create({
      data: { userId: employer.id, subscriptionId: sub.id, purpose: "wallet_recharge", amount: "25000.00", currencyCode: "INR", status: "succeeded", provider: "dev-sandbox", providerOrderRef: `dev_order_${i}_${Date.now()}`, createdAt: daysAgo(18) },
    });
    const wallet = await db.wallet.create({ data: { organisationId: org.id, currencyCode: "INR", balance: "0" } });
    let bal = new Prisma.Decimal(0);
    const entries = [
      { type: "recharge", reason: "wallet_recharge", amount: "25000.00", paymentOrderId: order.id, d: 18 },
      { type: "debit", reason: "profile_download", amount: "-1200.00", d: 12 },
      { type: "debit", reason: "outreach_message", amount: "-650.00", d: 6 },
    ] as const;
    for (const [k, e] of entries.entries()) {
      bal = bal.plus(e.amount);
      await db.walletLedgerEntry.create({
        data: { walletId: wallet.id, type: e.type, reason: e.reason, amount: e.amount, balanceAfter: bal, currencyCode: "INR", paymentOrderId: "paymentOrderId" in e ? e.paymentOrderId : null, idempotencyKey: `seed-${org.id}-${k}`, createdAt: daysAgo(e.d) },
      });
    }
    await db.wallet.update({ where: { id: wallet.id }, data: { balance: bal } });
    orgs.push({ id: org.id, name: o.name, employerId: employer.id, recruiterIds });
  }

  // Candidates
  const candidateProfiles: { id: string; userId: string }[] = [];
  const companiesPast = ["Lotus Softworks", "Harbor Systems", "Crescent Services", "Pinnacle Infotech", "Marina Digital", "Deccan Data Works", "Arcadia Solutions"];
  const colleges = ["Coromandel Institute of Technology", "Western Ghats University", "Bay of Bengal College of Engineering", "Vindhya Institute of Management", "Malabar Arts & Science College"];
  for (let i = 0; i < 120; i++) {
    const first = pick(FIRST);
    const last = pick(LAST);
    const createdAt = daysAgo(int(1, 180));
    const email = i === 0 ? "candidate@demo.talentra.test" : `${first}.${last}.${i}@demo.talentra.test`.toLowerCase();
    const user = await mkUser(email, i === 0 ? "Aditi Venkataraman" : `${first} ${last}`, "candidate", createdAt);
    const expMonths = i < 15 ? int(0, 6) : int(6, 150);
    const role = pick(JOB_ROLES)[0];
    const isStudent = i % 8 === 0;
    const profile = await db.candidateProfile.create({
      data: {
        userId: user.id, headline: expMonths < 12 ? `Aspiring ${role}` : `${role} · ${Math.floor(expMonths / 12)}+ yrs`, summary: `Fictional demo candidate focused on ${role.toLowerCase()} roles.`,
        cityId: pick(cities).id, totalExperienceMonths: expMonths, expectedSalary: String(int(4, 40) * 100000) + ".00", salaryCurrencyCode: "INR",
        noticePeriodDays: pick([0, 15, 30, 60, 90]), openToWork: rand() > 0.15, visibility: rand() > 0.9 ? "private" : rand() > 0.3 ? "employers_only" : "public",
        showContactToRecruiters: rand() > 0.4, institutionId: isStudent ? institution.id : null,
        enrolmentNumber: isStudent ? `CIT${2022 + (i % 3)}${String(i).padStart(4, "0")}` : null, graduationYear: isStudent ? 2026 + (i % 2) : null, createdAt,
      },
    });
    await db.candidateSkill.createMany({ data: sample(skills, int(3, 7)).map((sk) => ({ candidateProfileId: profile.id, skillId: sk.id, proficiency: int(2, 5) })) });
    await db.candidateLanguage.createMany({ data: [{ candidateProfileId: profile.id, languageId: english.id, proficiency: "fluent" }, ...(rand() > 0.5 ? [{ candidateProfileId: profile.id, languageId: tamil.id, proficiency: "native" }] : [])] });
    await db.candidateEducation.create({
      data: { candidateProfileId: profile.id, qualificationId: pick(quals.filter((q) => q.level >= 30)).id, institutionName: isStudent ? institution.name : pick(colleges), fieldOfStudy: pick(["Computer Science", "Electronics", "Commerce", "Business Administration", "Mechanical Engineering", "Mathematics"]), startDate: new Date(2014 + (i % 8), 6, 1), endDate: isStudent ? null : new Date(2018 + (i % 8), 4, 30), isCurrent: isStudent },
    });
    if (expMonths >= 6) {
      await db.candidateExperience.create({
        data: { candidateProfileId: profile.id, companyName: pick(companiesPast), title: role, employmentTypeId: fullTime.id, location: pick(cities).name, startDate: new Date(Date.now() - expMonths * 30 * 86400_000), isCurrent: true, description: "Delivered features end to end with a cross-functional team." },
      });
    }
    await db.resume.create({
      data: { candidateProfileId: profile.id, label: "Primary resume", version: 1, storageKey: `seed/${profile.id}/v1.pdf`, originalFileName: `${first}_${last}_Resume.pdf`, mimeType: "application/pdf", sizeBytes: int(80_000, 400_000), sha256: "0".repeat(64), isPrimary: true, createdAt },
    });
    candidateProfiles.push({ id: profile.id, userId: user.id });
  }

  // Jobs
  const jobs: { id: string; orgIdx: number; publishedAt: Date; isOpenToConsultants: boolean }[] = [];
  for (let j = 0; j < 42; j++) {
    const orgIdx = j % orgs.length;
    const k = Math.floor(j / orgs.length); // index of this job within its organisation
    const org = orgs[orgIdx]!;
    const jr = pick(jobRoles);
    const status = j < 34 ? "published" : j < 37 ? "draft" : j < 40 ? "closed" : "paused";
    // Jobs expire 60 days after publishing. Most are published within the last 45 days so they are
    // still live; four published jobs (j = 5, 13, 21, 29) are deliberately old so "Expired" shows up.
    const deliberatelyExpired = status === "published" && j % 8 === 5;
    const publishedAt = deliberatelyExpired ? daysAgo(int(65, 110)) : daysAgo(int(2, 45));
    const minL = int(4, 25);
    const job = await db.jobRequirement.create({
      data: {
        organisationId: org.id, createdById: org.employerId, title: jr.name, slug: `${slug(jr.name)}-${slug(org.name)}-${j}`, jobRoleId: jr.id,
        description: `Join ${org.name} as a ${jr.name}. You will work with a collaborative team on meaningful problems, own outcomes, and grow with structured mentorship.\n\nThis is a fictional demo listing.`,
        responsibilities: "• Own deliverables end to end\n• Collaborate across teams\n• Raise the quality bar",
        employmentTypeId: pick(empTypes.slice(0, 3)).id, workTypeId: pick(workTypes).id, cityId: pick(cities).id, positions: int(1, 4),
        experienceMinMonths: int(0, 4) * 12, experienceMaxMonths: int(5, 10) * 12, salaryMin: `${minL * 100000}.00`, salaryMax: `${(minL + int(3, 12)) * 100000}.00`, currencyCode: "INR",
        isOpenToConsultants: k % 3 === 0, status, publishedAt: status === "draft" ? null : publishedAt, expiresAt: status === "draft" ? null : new Date(publishedAt.getTime() + 60 * 86400_000),
        closedAt: status === "closed" ? daysAgo(int(1, 10)) : null, createdAt: new Date(publishedAt.getTime() - 86400_000),
        skills: { create: sample(skills, int(3, 6)).map((sk, k) => ({ skillId: sk.id, isMandatory: k < 2 })) },
        qualifications: { create: [{ qualificationId: pick(quals.filter((q) => q.level === 30)).id }] },
        questions: { create: [
          { prompt: "What is your notice period?", type: "single_choice", options: ["Immediate", "15 days", "30 days", "60+ days"], sortOrder: 0 },
          { prompt: "Why are you interested in this role?", type: "long_text", isRequired: false, sortOrder: 1 },
        ] },
        // Within each organisation, recruiter 1 gets its even-numbered jobs and recruiter 2 its odd ones, so each sees only their own.
        assignments: { create: [{ recruiterId: org.recruiterIds[k % 2]!, assignedById: org.employerId }] },
      },
    });
    jobs.push({ id: job.id, orgIdx, publishedAt, isOpenToConsultants: k % 3 === 0 });
  }

  // Applications with realistic funnel and full status history
  const flow: ApplicationStatus[] = ["applied", "shortlisted", "interview", "offered", "joined"];
  const liveJobs = jobs.filter((_, k) => k < 34 || k >= 37);
  let appCount = 0;
  for (const job of liveJobs) {
    const org = orgs[job.orgIdx]!;
    const applicants = sample(candidateProfiles, int(5, 16));
    for (const cp of applicants) {
      const r = rand();
      const depth = r < 0.45 ? 0 : r < 0.7 ? 1 : r < 0.85 ? 2 : r < 0.94 ? 3 : 4;
      const terminal: ApplicationStatus | null = depth < 4 && rand() < 0.25 ? (rand() < 0.8 ? "rejected" : "withdrawn") : null;
      const appliedAt = new Date(job.publishedAt.getTime() + int(0, 20) * 86400_000);
      if (appliedAt > new Date()) continue;
      const finalStatus = terminal ?? flow[depth]!;
      const actor = org.recruiterIds[0]!;
      // About 30% of applicants on consultant-open jobs are submitted by a consultant, who is recorded
      // as the submitter; consultancies see only the applications they submitted.
      const sourcedBy = job.isOpenToConsultants && rand() < 0.3 ? consultants[appCount % consultants.length]! : null;
      const history: Prisma.ApplicationStatusHistoryCreateWithoutApplicationInput[] = [{ toStatus: "applied", createdAt: appliedAt, actor: { connect: { id: sourcedBy?.id ?? cp.userId } } }];
      let t = appliedAt.getTime();
      for (let d = 1; d <= depth; d++) {
        t += int(1, 6) * 86400_000;
        history.push({ fromStatus: flow[d - 1], toStatus: flow[d]!, createdAt: new Date(Math.min(t, Date.now())), actor: { connect: { id: flow[d] === "joined" ? cp.userId : actor } } });
      }
      if (terminal) {
        t += int(1, 4) * 86400_000;
        history.push({ fromStatus: flow[depth], toStatus: terminal, createdAt: new Date(Math.min(t, Date.now())), actor: { connect: { id: terminal === "withdrawn" ? cp.userId : actor } } });
      }
      const resume = await db.resume.findFirst({ where: { candidateProfileId: cp.id, isPrimary: true }, select: { id: true } });
      const app = await db.application.create({
        data: {
          jobRequirementId: job.id, candidateProfileId: cp.id, resumeId: resume?.id, status: finalStatus,
          source: sourcedBy ? "consultant" : "direct", sourcedById: sourcedBy?.id ?? null, appliedAt, statusChangedAt: new Date(Math.min(t, Date.now())),
          history: { create: history },
        },
      });
      appCount++;
      if (depth >= 2) {
        const interview = await db.interview.create({
          data: { applicationId: app.id, title: "Technical round", mode: pick(["video", "in_person", "phone"] as const), scheduledAt: new Date(appliedAt.getTime() + 5 * 86400_000), interviewerId: org.employerId, scheduledById: actor, status: depth > 2 || terminal ? "completed" : "scheduled", locationOrLink: "https://meet.example/talentra-demo" },
        });
        if (depth > 2 || terminal) {
          await db.interviewFeedback.create({ data: { interviewId: interview.id, authorId: org.employerId, rating: int(3, 5), recommendation: pick(["strong_yes", "yes", "neutral"] as const), strengths: "Clear communication and solid fundamentals." } });
        }
      }
      if (depth >= 3) {
        await db.jobOffer.create({
          data: { applicationId: app.id, createdById: org.employerId, title: "Offer of employment", salary: `${int(8, 30) * 100000}.00`, currencyCode: "INR", joiningDate: new Date(Date.now() + 30 * 86400_000), status: depth === 4 ? "accepted" : "extended", respondedAt: depth === 4 ? new Date(t) : null },
        });
      }
    }
  }

  // Candidate-initiated block (demo): the demo candidate blocks recruiter #2 of the first org.
  const demoCandidate = candidateProfiles[0]!;
  await db.candidateBlock.create({ data: { candidateProfileId: demoCandidate.id, blockedUserId: orgs[0]!.recruiterIds[1]!, reason: "Prefer not to be contacted" } });

  // Bookmarks, activity and notifications for the demo candidate
  for (const job of sample(liveJobs, 4)) {
    await db.jobBookmark.upsert({ where: { candidateProfileId_jobRequirementId: { candidateProfileId: demoCandidate.id, jobRequirementId: job.id } }, update: {}, create: { candidateProfileId: demoCandidate.id, jobRequirementId: job.id } });
  }
  await db.notification.createMany({
    data: [
      { userId: demoCandidate.userId, type: "application.status", title: "You've been shortlisted", body: "Northwind Analytics shortlisted your application.", link: "/app/applications", createdAt: daysAgo(1) },
      { userId: demoCandidate.userId, type: "job.recommendation", title: "3 new jobs match your skills", body: "New roles in Chennai and Bengaluru match your profile.", link: "/app/jobs", createdAt: daysAgo(2) },
      { userId: demoCandidate.userId, type: "profile.viewed", title: "Your profile was viewed", body: "A recruiter viewed your profile this week.", link: "/app/profile", createdAt: daysAgo(4), readAt: daysAgo(3) },
    ],
  });

  // Sourcing request (module 8): employer asks a consultant to source for a consultant-open job
  const consultantJob = jobs.find((j) => j.isOpenToConsultants)!;
  await db.sourcingRequest.create({
    data: { jobRequirementId: consultantJob.id, consultantId: consultants[0]!.id, requestedById: orgs[consultantJob.orgIdx]!.employerId, message: "Looking for 5 strong profiles with 3+ years of experience.", targetCount: 5, status: "pending" },
  });

  // FAQs (module 10)
  const faqs = [
    ["candidate", "Who can see my profile?", "Only employers and recruiters you haven't blocked, according to your visibility setting. Private profiles are hidden from search but visible to employers you apply to."],
    ["candidate", "How do I block a company or recruiter?", "Go to Privacy & blocking and add the company or person. Blocked parties can no longer find or view your profile."],
    ["employer", "Why can't my recruiter see a job?", "Recruiters only see jobs they are assigned to. Assign them from the job's settings."],
  ];
  await db.faq.createMany({ data: faqs.map(([audience, question, answer], i) => ({ audience: audience!, question: question!, answer: answer!, sortOrder: i })) });

  await db.auditLog.create({ data: { actorId: superAdmin.id, actorRole: "super_admin", action: "seed.completed", entityType: "system", metadata: { candidates: candidateProfiles.length, jobs: jobs.length, applications: appCount } } });
  console.log(`• Demo world created: ${orgs.length} employers, ${candidateProfiles.length} candidates, ${jobs.length} jobs, ${appCount} applications.`);
}

/** Derives every candidate's profile strength from their stored data (safe to re-run). */
async function syncCompletionScores() {
  const profiles = await db.candidateProfile.findMany({ select: { id: true, completionScore: true, ...PROFILE_SCORE_SELECT } });
  let changed = 0;
  for (const p of profiles) {
    const score = scoreProfile(p);
    if (score !== p.completionScore) {
      await db.candidateProfile.update({ where: { id: p.id }, data: { completionScore: score } });
      changed++;
    }
  }
  return changed;
}

async function main() {
  console.log("Seeding reference data…");
  await seedReference();
  console.log("Seeding demo data…");
  await seedDemo();
  const fixed = await syncCompletionScores();
  console.log(`• Profile strength recalculated for ${fixed} candidate(s).`);
  console.log("Done.");
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
