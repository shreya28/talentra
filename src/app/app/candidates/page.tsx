import type { Metadata } from "next";
import Link from "next/link";
import { z } from "zod";
import { MapPin, Users } from "lucide-react";
import { PageHeader } from "@/components/shell/page-header";
import { Avatar, Badge, Card, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { requirePermission } from "@/lib/auth/session";
import { experienceLabel } from "@/lib/utils";
import { searchCandidates } from "@/server/candidates";
import { getLookups } from "@/server/jobs";

export const metadata: Metadata = { title: "Candidates" };

const params = z.object({
  q: z.string().max(100).optional(),
  city: z.string().uuid().optional().catch(undefined),
  skill: z.string().uuid().optional().catch(undefined),
  min: z.coerce.number().int().min(0).max(50).optional().catch(undefined),
  max: z.coerce.number().int().min(0).max(50).optional().catch(undefined),
  open: z.literal("1").optional().catch(undefined),
  page: z.coerce.number().int().min(1).max(500).optional().catch(undefined),
});

export default async function CandidatesPage({ searchParams }: PageProps<"/app/candidates">) {
  const user = await requirePermission("candidate:search");
  const raw = Object.fromEntries(Object.entries(await searchParams).map(([k, v]) => [k, Array.isArray(v) ? v[0] : v || undefined]));
  const p = params.parse(raw);
  const [result, lookups] = await Promise.all([
    searchCandidates(user, { q: p.q, cityId: p.city, skillId: p.skill, minYears: p.min, maxYears: p.max, openToWork: p.open === "1", page: p.page }),
    getLookups(),
  ]);
  const pageHref = (n: number) => `?${new URLSearchParams({ ...Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])), page: String(n) })}`;

  return (
    <>
      <PageHeader title="Candidates" description="Search candidates who have made their profile visible to employers. Candidates who blocked your company never appear." />
      <Card className="mb-4 p-4">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6" role="search">
          <Field label="Keywords" htmlFor="c-q" className="lg:col-span-2"><Input id="c-q" name="q" defaultValue={p.q} placeholder="Title, skill or name" maxLength={100} /></Field>
          <Field label="City" htmlFor="c-city"><Select id="c-city" name="city" defaultValue={p.city ?? ""}><option value="">Any city</option>{lookups.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Skill" htmlFor="c-skill"><Select id="c-skill" name="skill" defaultValue={p.skill ?? ""}><option value="">Any skill</option>{lookups.skills.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</Select></Field>
          <Field label="Experience (years)" htmlFor="c-min">
            <div className="flex items-center gap-1.5"><Input id="c-min" name="min" type="number" min={0} max={50} defaultValue={p.min} placeholder="Min" aria-label="Minimum years" /><Input name="max" type="number" min={0} max={50} defaultValue={p.max} placeholder="Max" aria-label="Maximum years" /></div>
          </Field>
          <div className="flex items-end gap-2">
            <label className="flex h-9 items-center gap-1.5 text-[13px]"><input type="checkbox" name="open" value="1" defaultChecked={p.open === "1"} className="size-4 accent-brand-600" />Open to work</label>
            <Button type="submit" size="sm">Search</Button>
          </div>
        </form>
      </Card>
      <p className="mb-2 text-[13px] text-fg-muted"><span className="font-medium text-fg tabular">{result.total.toLocaleString("en-IN")}</span> candidates</p>
      {result.rows.length === 0 ? (
        <Card><EmptyState icon={<Users />} title="No candidates match" description="Try fewer filters or other keywords." /></Card>
      ) : (
        <Card>
          <ul className="divide-y divide-line">
            {result.rows.map((c) => (
              <li key={c.id} className="flex items-start gap-3 px-4 py-3">
                <Avatar name={c.user.fullName} className="size-9" />
                <div className="min-w-0 flex-1">
                  <Link href={`/app/candidates/${c.id}`} className="font-medium text-fg hover:text-brand-700">{c.user.fullName}</Link>
                  <p className="truncate text-[13px] text-fg-muted">{c.headline ?? "—"}</p>
                  <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-fg-subtle">
                    <span className="flex items-center gap-1"><MapPin className="size-3" />{c.city?.name ?? "—"}</span>
                    <span>{experienceLabel(c.totalExperienceMonths)}</span>
                    {c.noticePeriodDays !== null && <span>Notice {c.noticePeriodDays} days</span>}
                  </p>
                  {c.skills.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{c.skills.map((s) => <Badge key={s.skill.name}>{s.skill.name}</Badge>)}</div>}
                </div>
                {c.openToWork && <Badge tone="success">Open to work</Badge>}
              </li>
            ))}
          </ul>
        </Card>
      )}
      {result.pages > 1 && (
        <nav className="mt-4 flex items-center justify-between text-[13px]" aria-label="Pages">
          {result.page > 1 ? <Button size="sm" variant="secondary" asChild><Link href={pageHref(result.page - 1)}>Previous</Link></Button> : <span />}
          <span className="text-fg-muted">Page {result.page} of {result.pages}</span>
          {result.page < result.pages ? <Button size="sm" variant="secondary" asChild><Link href={pageHref(result.page + 1)}>Next</Link></Button> : <span />}
        </nav>
      )}
    </>
  );
}
