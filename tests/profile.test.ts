import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { PROFILE_SCORE_SELECT, scoreProfile } from "@/lib/profile-score";

describe("profile strength", () => {
  it("is derived from stored data for every seeded candidate", async () => {
    const profiles = await db.candidateProfile.findMany({ select: { completionScore: true, ...PROFILE_SCORE_SELECT } });
    expect(profiles.length).toBeGreaterThan(0);
    for (const p of profiles) expect(p.completionScore).toBe(scoreProfile(p));
  });

  it("scores an empty profile at zero and a complete one at 100", () => {
    const empty = { headline: null, summary: null, cityId: null, expectedSalary: null, noticePeriodDays: null, user: { phone: null }, _count: { skills: 0, educations: 0, experiences: 0, resumes: 0, languages: 0 } };
    expect(scoreProfile(empty)).toBe(0);
    expect(
      scoreProfile({
        headline: "Data engineer", summary: "x".repeat(80), cityId: "c", expectedSalary: 1, noticePeriodDays: 30, user: { phone: "+910000000000" },
        _count: { skills: 3, educations: 1, experiences: 1, resumes: 1, languages: 1 },
      }),
    ).toBe(100);
  });
});
