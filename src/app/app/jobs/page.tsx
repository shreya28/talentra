import type { Metadata } from "next";
import Link from "next/link";
import { SearchX } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { JobCard } from "@/components/jobs/job-card";
import { Button } from "@/components/ui/button";
import { Card, EmptyState } from "@/components/ui/surface";
import { requirePermission } from "@/lib/auth/session";
import { db } from "@/lib/db";
import { jobSearchSchema } from "@/lib/validation/jobs";
import { getLookups, searchPublishedJobs } from "@/server/jobs";
import { formatNumber } from "@/lib/utils";
import { JobFilters } from "./job-filters";

export const metadata: Metadata = { title: "Find jobs" };

export default async function JobsPage({ searchParams }: PageProps<"/app/jobs">) {
  const user = await requirePermission("job:read_published");
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v]));
  const parsed = jobSearchSchema.safeParse(raw);
  const filters = parsed.success ? parsed.data : jobSearchSchema.parse({});
  const [result, lookups] = await Promise.all([searchPublishedJobs(filters), getLookups()]);

  // Record search history for candidates (module 3) — only meaningful searches, not plain page views.
  if (user.candidateProfileId && (filters.q || filters.city || filters.workType)) {
    await db.jobSearchHistory.create({
      data: { candidateProfileId: user.candidateProfileId, query: filters.q, filters: { city: filters.city, workType: filters.workType, employmentType: filters.employmentType }, resultCount: result.total },
    });
  }

  const pageHref = (p: number) => {
    const sp = new URLSearchParams(Object.entries({ ...raw, page: String(p) }).filter(([, v]) => v) as [string, string][]);
    return `/app/jobs?${sp}`;
  };

  return (
    <>
      <PageHeader title="Find jobs" description={`${formatNumber(result.total)} open roles`} />
      <div className="grid gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
        <JobFilters
          // Remount selects when filters change (e.g. Reset) without remounting on keyword typing.
          key={[filters.city, filters.workType, filters.employmentType, filters.minSalary, filters.sort].join("|")}
          lookups={{ cities: lookups.cities, workTypes: lookups.workTypes, employmentTypes: lookups.employmentTypes }} initial={filters} />
        <div>
          {result.items.length === 0 ? (
            <Card>
              <EmptyState icon={<SearchX />} title="No jobs match these filters" description="Try a broader keyword, another city, or remove a filter." action={<Button variant="secondary" size="sm" asChild><Link href="/app/jobs">Clear filters</Link></Button>} />
            </Card>
          ) : (
            <div className="grid gap-3">
              {result.items.map((j) => <JobCard key={j.id} job={j} />)}
            </div>
          )}
          {result.pageCount > 1 && (
            <nav aria-label="Pagination" className="mt-6 flex items-center justify-between text-[13px]">
              <span className="text-fg-muted">Page {result.page} of {result.pageCount}</span>
              <div className="flex gap-2">
                <Button variant="secondary" size="sm" asChild={result.page > 1} disabled={result.page <= 1}>
                  {result.page > 1 ? <Link href={pageHref(result.page - 1)}>Previous</Link> : "Previous"}
                </Button>
                <Button variant="secondary" size="sm" asChild={result.page < result.pageCount} disabled={result.page >= result.pageCount}>
                  {result.page < result.pageCount ? <Link href={pageHref(result.page + 1)}>Next</Link> : "Next"}
                </Button>
              </div>
            </nav>
          )}
        </div>
      </div>
    </>
  );
}
