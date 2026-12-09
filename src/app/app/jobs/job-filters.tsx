"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Card } from "@/components/ui/surface";
import type { JobSearch } from "@/lib/validation/jobs";

type Opt = { id: string; name: string };

export function JobFilters({ lookups, initial }: { lookups: { cities: Opt[]; workTypes: Opt[]; employmentTypes: Opt[] }; initial: JobSearch }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState(initial.q ?? "");
  const first = useRef(true);

  function update(next: Record<string, string | undefined>) {
    const sp = new URLSearchParams(params);
    for (const [k, v] of Object.entries(next)) { if (v) sp.set(k, v); else sp.delete(k); }
    sp.delete("page");
    startTransition(() => router.replace(`${pathname}?${sp}`, { scroll: false }));
  }

  // Debounced keyword search.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const t = setTimeout(() => update({ q: q.trim() || undefined }), 350);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q]);

  return (
    <Card className="h-fit p-4 lg:sticky lg:top-20">
      <div className="mb-4 flex items-center justify-between">
        <p className="flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="size-4 text-ink-400" /> Filters</p>
        {pending && <span className="text-xs text-fg-subtle" aria-live="polite">Updating…</span>}
      </div>
      <div className="flex flex-col gap-4">
        <Field label="Keyword" htmlFor="q">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
            <Input id="q" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Title, skill or company" className="pl-8" />
          </div>
        </Field>
        <Field label="City" htmlFor="city">
          <Select id="city" defaultValue={initial.city ?? ""} onChange={(e) => update({ city: e.target.value || undefined })}>
            <option value="">Any city</option>
            {lookups.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Work type" htmlFor="workType">
          <Select id="workType" defaultValue={initial.workType ?? ""} onChange={(e) => update({ workType: e.target.value || undefined })}>
            <option value="">Any</option>
            {lookups.workTypes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Employment type" htmlFor="employmentType">
          <Select id="employmentType" defaultValue={initial.employmentType ?? ""} onChange={(e) => update({ employmentType: e.target.value || undefined })}>
            <option value="">Any</option>
            {lookups.employmentTypes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </Select>
        </Field>
        <Field label="Minimum salary (₹ per year)" htmlFor="minSalary">
          <Select id="minSalary" defaultValue={initial.minSalary?.toString() ?? ""} onChange={(e) => update({ minSalary: e.target.value || undefined })}>
            <option value="">Any</option>
            {[300000, 600000, 1000000, 1500000, 2500000].map((v) => <option key={v} value={v}>₹{v / 100000} lakh+</option>)}
          </Select>
        </Field>
        <Field label="Sort by" htmlFor="sort">
          <Select id="sort" defaultValue={initial.sort} onChange={(e) => update({ sort: e.target.value === "recent" ? undefined : e.target.value })}>
            <option value="recent">Most recent</option>
            <option value="salary">Highest salary</option>
          </Select>
        </Field>
        <Button variant="ghost" size="sm" onClick={() => { setQ(""); startTransition(() => router.replace(pathname)); }}>Reset filters</Button>
      </div>
    </Card>
  );
}
