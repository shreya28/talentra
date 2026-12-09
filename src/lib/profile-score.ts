/**
 * Profile completion ("profile strength") rules, shared by the app and the seed so the score
 * is always derived from stored data. Weights sum to 100.
 */
export const PROFILE_SCORE_SELECT = {
  headline: true,
  summary: true,
  cityId: true,
  expectedSalary: true,
  noticePeriodDays: true,
  user: { select: { phone: true } },
  _count: { select: { skills: true, educations: true, experiences: true, resumes: true, languages: true } },
} as const;

type ScoreInput = {
  headline: string | null;
  summary: string | null;
  cityId: string | null;
  expectedSalary: unknown;
  noticePeriodDays: number | null;
  user: { phone: string | null };
  _count: { skills: number; educations: number; experiences: number; resumes: number; languages: number };
};

export function scoreProfile(p: ScoreInput): number {
  const checks: [boolean, number][] = [
    [!!p.headline, 10],
    [!!p.summary && p.summary.length >= 80, 15],
    [!!p.cityId, 5],
    [!!p.user.phone, 5],
    [p.expectedSalary !== null, 5],
    [p.noticePeriodDays !== null, 5],
    [p._count.skills >= 3, 15],
    [p._count.educations > 0, 10],
    [p._count.experiences > 0, 10],
    [p._count.resumes > 0, 15],
    [p._count.languages > 0, 5],
  ];
  return checks.reduce((s, [ok, w]) => s + (ok ? w : 0), 0);
}
