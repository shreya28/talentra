"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api, ApiClientError } from "@/lib/api/client";

type Opt = { id: string; name: string };
type Values = { fullName: string; phone: string; headline: string; summary: string; cityId: string; experienceYears: number; expectedSalary: number | ""; noticePeriodDays: number | ""; skillIds: string[] };

export function ProfileForm({ initial, lookups }: { initial: Values; lookups: { cities: Opt[]; skills: Opt[] } }) {
  const router = useRouter();
  const [v, setV] = useState(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [skillQ, setSkillQ] = useState("");
  const names = useMemo(() => new Map(lookups.skills.map((s) => [s.id, s.name])), [lookups.skills]);
  const matches = lookups.skills.filter((s) => !v.skillIds.includes(s.id) && s.name.toLowerCase().includes(skillQ.toLowerCase())).slice(0, 8);
  const set = <K extends keyof Values>(k: K, val: Values[K]) => setV((s) => ({ ...s, [k]: val }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (v.fullName.trim().length < 2) { setErrors({ fullName: "Enter your full name" }); return; }
    setSaving(true);
    setErrors({});
    try {
      const res = await api<{ completionScore: number }>("/api/me/profile", { method: "PATCH", body: v });
      toast.success(`Profile saved · ${res.completionScore}% complete`);
      router.refresh();
    } catch (err) {
      if (err instanceof ApiClientError) { setErrors(err.fieldErrors); toast.error(err.message); } else toast.error("Could not save profile");
    } finally { setSaving(false); }
  }

  return (
    <form onSubmit={save} noValidate>
      <Card>
        <CardHeader title="Basics" action={<Button type="submit" loading={saving}>Save profile</Button>} />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" htmlFor="fullName" error={errors.fullName} required><Input id="fullName" value={v.fullName} onChange={(e) => set("fullName", e.target.value)} aria-invalid={!!errors.fullName} /></Field>
          <Field label="Phone" htmlFor="phone" error={errors.phone} hint="Shared only with employers you allow to contact you"><Input id="phone" value={v.phone} onChange={(e) => set("phone", e.target.value)} inputMode="tel" aria-invalid={!!errors.phone} /></Field>
          <Field label="Headline" htmlFor="headline" className="sm:col-span-2"><Input id="headline" value={v.headline} maxLength={200} onChange={(e) => set("headline", e.target.value)} placeholder="e.g. Backend engineer · Node.js, PostgreSQL" /></Field>
          <Field label="Summary" htmlFor="summary" hint="80+ characters improves your profile strength" className="sm:col-span-2"><Textarea id="summary" rows={5} maxLength={3000} value={v.summary} onChange={(e) => set("summary", e.target.value)} /></Field>
          <Field label="Current city" htmlFor="cityId"><Select id="cityId" value={v.cityId} onChange={(e) => set("cityId", e.target.value)}><option value="">Select…</option>{lookups.cities.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
          <Field label="Total experience (years)" htmlFor="experienceYears" error={errors.experienceYears}><Input id="experienceYears" type="number" min={0} max={50} value={v.experienceYears} onChange={(e) => set("experienceYears", Number(e.target.value))} /></Field>
          <Field label="Expected CTC (₹ per year)" htmlFor="expectedSalary" error={errors.expectedSalary}><Input id="expectedSalary" type="number" min={0} step={10000} value={v.expectedSalary} onChange={(e) => set("expectedSalary", e.target.value === "" ? "" : Number(e.target.value))} /></Field>
          <Field label="Notice period" htmlFor="noticePeriodDays"><Select id="noticePeriodDays" value={String(v.noticePeriodDays)} onChange={(e) => set("noticePeriodDays", e.target.value === "" ? "" : Number(e.target.value))}><option value="">Select…</option>{[0, 15, 30, 60, 90].map((d) => <option key={d} value={d}>{d === 0 ? "Immediate" : `${d} days`}</option>)}</Select></Field>
          <div className="sm:col-span-2">
            <Field label="Skills" htmlFor="skillq" error={errors.skillIds} hint="Add at least three skills"><Input id="skillq" value={skillQ} onChange={(e) => setSkillQ(e.target.value)} placeholder="Search skills…" /></Field>
            {skillQ && (
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                {matches.map((s) => <button type="button" key={s.id} onClick={() => { set("skillIds", [...v.skillIds, s.id]); setSkillQ(""); }} className="rounded-xs border border-line-strong px-2 py-1 text-xs hover:border-brand-500 hover:bg-brand-50">+ {s.name}</button>)}
                {matches.length === 0 && <span className="text-xs text-fg-muted">No matching skills</span>}
              </div>
            )}
            <div className="mt-3 flex flex-wrap gap-1.5">
              {v.skillIds.map((id) => (
                <span key={id} className="inline-flex items-center gap-1 rounded-xs bg-ink-100 px-2 py-1 text-xs text-ink-700">
                  {names.get(id)}
                  <button type="button" aria-label={`Remove ${names.get(id)}`} onClick={() => set("skillIds", v.skillIds.filter((x) => x !== id))}><X className="size-3" /></button>
                </span>
              ))}
            </div>
          </div>
        </CardBody>
      </Card>
    </form>
  );
}
