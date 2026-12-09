import "server-only";
import type { Prisma } from "@/generated/prisma/client";
import { db } from "@/lib/db";
import type { JobSearch } from "@/lib/validation/jobs";

export const PAGE_SIZE = 20;

/** Only what the public job board may show: published, unexpired, live organisations. */
export function publicJobsWhere(): Prisma.JobRequirementWhereInput {
  return {
    status: "published",
    deletedAt: null,
    OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }],
    organisation: { status: "active", deletedAt: null },
  };
}

export const jobCardSelect = {
  id: true,
  slug: true,
  title: true,
  positions: true,
  salaryMin: true,
  salaryMax: true,
  currencyCode: true,
  isSalaryVisible: true,
  experienceMinMonths: true,
  experienceMaxMonths: true,
  publishedAt: true,
  organisation: { select: { name: true, slug: true, verificationStatus: true } },
  city: { select: { name: true } },
  workType: { select: { name: true } },
  employmentType: { select: { name: true } },
  skills: { select: { skill: { select: { name: true } } }, take: 5 },
} satisfies Prisma.JobRequirementSelect;

export async function searchPublishedJobs(f: JobSearch) {
  const and: Prisma.JobRequirementWhereInput[] = [publicJobsWhere()];
  if (f.q) {
    and.push({
      OR: [
        { title: { contains: f.q, mode: "insensitive" } },
        { organisation: { name: { contains: f.q, mode: "insensitive" } } },
        { skills: { some: { skill: { name: { contains: f.q, mode: "insensitive" } } } } },
      ],
    });
  }
  if (f.city) and.push({ cityId: f.city });
  if (f.workType) and.push({ workTypeId: f.workType });
  if (f.employmentType) and.push({ employmentTypeId: f.employmentType });
  if (f.minSalary !== undefined) and.push({ salaryMax: { gte: f.minSalary } });
  if (f.maxExperience !== undefined) and.push({ experienceMinMonths: { lte: f.maxExperience * 12 } });

  const where = { AND: and };
  const [total, items] = await Promise.all([
    db.jobRequirement.count({ where }),
    db.jobRequirement.findMany({
      where,
      orderBy: f.sort === "salary" ? [{ salaryMax: { sort: "desc", nulls: "last" } }, { id: "desc" }] : [{ publishedAt: "desc" }, { id: "desc" }],
      skip: (f.page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: jobCardSelect,
    }),
  ]);
  return { items, total, page: f.page, pageCount: Math.max(1, Math.ceil(total / PAGE_SIZE)) };
}

export async function getLookups() {
  const [cities, workTypes, employmentTypes, skills, jobRoles] = await Promise.all([
    db.city.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.workType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.employmentType.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.skill.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.jobRole.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  return { cities, workTypes, employmentTypes, skills, jobRoles };
}
