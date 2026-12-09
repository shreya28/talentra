"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useFieldArray, useForm, useWatch, type Resolver } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Plus, Search, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { api, ApiClientError } from "@/lib/api/client";
import { jobUpsertSchema, type JobUpsertInput } from "@/lib/validation/jobs";

type Opt = { id: string; name: string };
type Lookups = { cities: Opt[]; workTypes: Opt[]; employmentTypes: Opt[]; skills: Opt[]; jobRoles: Opt[] };

export function JobForm({ lookups }: { lookups: Lookups }) {
  const router = useRouter();
  const [intent, setIntent] = useState<"draft" | "publish">("draft");
  const [skillQuery, setSkillQuery] = useState("");
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isSubmitting },
  } = useForm<JobUpsertInput>({
    resolver: zodResolver(jobUpsertSchema) as Resolver<JobUpsertInput>,
    defaultValues: { positions: 1, experienceMinYears: 0, currencyCode: "INR", isSalaryVisible: true, isOpenToConsultants: false, skillIds: [], expiresInDays: 60, questions: [] },
  });
  const questions = useFieldArray({ control, name: "questions" });
  const skillIds = useWatch({ control, name: "skillIds" });
  const questionValues = useWatch({ control, name: "questions" });
  const skillName = useMemo(() => new Map(lookups.skills.map((s) => [s.id, s.name])), [lookups.skills]);
  const skillMatches = lookups.skills.filter((s) => !skillIds.includes(s.id) && s.name.toLowerCase().includes(skillQuery.toLowerCase())).slice(0, 8);

  const onSubmit = handleSubmit(async (values) => {
    try {
      const job = await api<{ id: string }>("/api/employer/jobs", { method: "POST", body: values });
      if (intent === "publish") {
        await api(`/api/employer/jobs/${job.id}/state`, { method: "POST", body: { action: "publish", expiresInDays: values.expiresInDays } });
        toast.success("Job published");
      } else toast.success("Draft saved");
      router.push("/app/employer/jobs");
      router.refresh();
    } catch (e) {
      if (e instanceof ApiClientError) {
        for (const [k, msg] of Object.entries(e.fieldErrors)) setError(k as keyof JobUpsertInput, { message: msg });
        toast.error(e.message);
      } else toast.error("Could not save the job");
    }
  });

  const err = (k: keyof JobUpsertInput) => (errors[k] as { message?: string } | undefined)?.message;

  return (
    <form onSubmit={onSubmit} noValidate className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Role" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Job title" htmlFor="title" error={err("title")} required className="sm:col-span-2">
              <Input id="title" aria-invalid={!!errors.title} placeholder="e.g. Senior Backend Engineer" {...register("title")} />
            </Field>
            <Field label="Job family" htmlFor="jobRoleId" hint="Improves search and analytics">
              <Select id="jobRoleId" {...register("jobRoleId")}><option value="">Select…</option>{lookups.jobRoles.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
            </Field>
            <Field label="Openings" htmlFor="positions" error={err("positions")} required>
              <Input id="positions" type="number" min={1} {...register("positions")} />
            </Field>
            <Field label="Description" htmlFor="description" error={err("description")} required hint="At least 50 characters. Plain text; line breaks are kept." className="sm:col-span-2">
              <Textarea id="description" rows={8} aria-invalid={!!errors.description} {...register("description")} />
            </Field>
            <Field label="Key responsibilities" htmlFor="responsibilities" className="sm:col-span-2">
              <Textarea id="responsibilities" rows={4} {...register("responsibilities")} />
            </Field>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Requirements" />
          <CardBody className="grid gap-4 sm:grid-cols-2">
            <Field label="Minimum experience (years)" htmlFor="experienceMinYears" error={err("experienceMinYears")} required>
              <Input id="experienceMinYears" type="number" min={0} {...register("experienceMinYears")} />
            </Field>
            <Field label="Maximum experience (years)" htmlFor="experienceMaxYears" error={err("experienceMaxYears")}>
              <Input id="experienceMaxYears" type="number" min={0} {...register("experienceMaxYears")} />
            </Field>
            <div className="sm:col-span-2">
              <Field label="Skills" htmlFor="skill-search" error={err("skillIds")} required hint="The first three are marked mandatory.">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-fg-subtle" />
                  <Input id="skill-search" className="pl-8" placeholder="Search skills…" value={skillQuery} onChange={(e) => setSkillQuery(e.target.value)} />
                </div>
              </Field>
              {skillQuery && (
                <div className="mt-1 flex flex-wrap gap-1.5">
                  {skillMatches.length === 0 && <span className="text-xs text-fg-muted">No matching skills</span>}
                  {skillMatches.map((s) => (
                    <button type="button" key={s.id} onClick={() => { setValue("skillIds", [...skillIds, s.id], { shouldValidate: true }); setSkillQuery(""); }} className="rounded-xs border border-line-strong px-2 py-1 text-xs hover:border-brand-500 hover:bg-brand-50">
                      + {s.name}
                    </button>
                  ))}
                </div>
              )}
              <div className="mt-3 flex flex-wrap gap-1.5">
                {skillIds.map((id, i) => (
                  <span key={id} className={i < 3 ? "inline-flex items-center gap-1 rounded-xs bg-brand-50 px-2 py-1 text-xs text-brand-800 ring-1 ring-brand-200" : "inline-flex items-center gap-1 rounded-xs bg-ink-100 px-2 py-1 text-xs text-ink-700"}>
                    {skillName.get(id)}
                    <button type="button" aria-label={`Remove ${skillName.get(id)}`} onClick={() => setValue("skillIds", skillIds.filter((x) => x !== id), { shouldValidate: true })}><X className="size-3" /></button>
                  </span>
                ))}
              </div>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Screening questions" description="Optional. Candidates answer these when applying." action={<Button type="button" variant="secondary" size="sm" onClick={() => questions.append({ prompt: "", type: "short_text", isRequired: true })} disabled={questions.fields.length >= 10}><Plus /> Add question</Button>} />
          <CardBody className="space-y-4">
            {questions.fields.length === 0 && <p className="text-[13px] text-fg-muted">No screening questions.</p>}
            {questions.fields.map((f, i) => {
              const type = questionValues?.[i]?.type;
              const qErr = errors.questions?.[i];
              return (
                <div key={f.id} className="rounded-md border border-line p-3">
                  <div className="grid gap-3 sm:grid-cols-[1fr_180px_auto]">
                    <Field label={`Question ${i + 1}`} htmlFor={`q${i}`} error={qErr?.prompt?.message}>
                      <Input id={`q${i}`} {...register(`questions.${i}.prompt`)} />
                    </Field>
                    <Field label="Answer type" htmlFor={`qt${i}`}>
                      <Select id={`qt${i}`} {...register(`questions.${i}.type`)}>
                        <option value="short_text">Short text</option><option value="long_text">Long text</option><option value="single_choice">Single choice</option><option value="yes_no">Yes / No</option><option value="number">Number</option>
                      </Select>
                    </Field>
                    <Button type="button" variant="ghost" size="icon" className="self-end" aria-label={`Remove question ${i + 1}`} onClick={() => questions.remove(i)}><Trash2 /></Button>
                  </div>
                  {type === "single_choice" && (
                    <Field label="Options (comma-separated)" htmlFor={`qo${i}`} error={qErr?.options?.message} className="mt-3">
                      <Input id={`qo${i}`} onChange={(e) => setValue(`questions.${i}.options`, e.target.value.split(",").map((s) => s.trim()).filter(Boolean))} />
                    </Field>
                  )}
                  <label className="mt-3 flex items-center gap-2 text-[13px] text-ink-600"><Checkbox {...register(`questions.${i}.isRequired`)} /> Required</label>
                </div>
              );
            })}
          </CardBody>
        </Card>
      </div>

      <div className="space-y-6 lg:sticky lg:top-20 lg:h-fit">
        <Card>
          <CardHeader title="Location & type" />
          <CardBody className="grid gap-4">
            <Field label="Employment type" htmlFor="employmentTypeId" error={err("employmentTypeId")} required>
              <Select id="employmentTypeId" aria-invalid={!!errors.employmentTypeId} {...register("employmentTypeId")}><option value="">Select…</option>{lookups.employmentTypes.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
            </Field>
            <Field label="Work type" htmlFor="workTypeId" error={err("workTypeId")} required>
              <Select id="workTypeId" aria-invalid={!!errors.workTypeId} {...register("workTypeId")}><option value="">Select…</option>{lookups.workTypes.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
            </Field>
            <Field label="City" htmlFor="cityId" hint="Leave empty for fully remote roles">
              <Select id="cityId" {...register("cityId")}><option value="">Remote / any</option>{lookups.cities.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</Select>
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Compensation" description="Annual CTC in ₹" />
          <CardBody className="grid gap-4">
            <div className="grid grid-cols-2 gap-3">
              <Field label="Minimum" htmlFor="salaryMin" error={err("salaryMin")}><Input id="salaryMin" type="number" min={0} step={10000} {...register("salaryMin")} /></Field>
              <Field label="Maximum" htmlFor="salaryMax" error={err("salaryMax")}><Input id="salaryMax" type="number" min={0} step={10000} {...register("salaryMax")} /></Field>
            </div>
            <label className="flex items-center gap-2 text-[13px] text-ink-600"><Checkbox {...register("isSalaryVisible")} /> Show salary to candidates</label>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Distribution" />
          <CardBody className="grid gap-4">
            <label className="flex items-start gap-2 text-[13px] text-ink-600"><Checkbox className="mt-0.5" {...register("isOpenToConsultants")} /> <span>Open to consultants <span className="block text-xs text-fg-muted">External consultants can source candidates for this job.</span></span></label>
            <Field label="Keep listing open for" htmlFor="expiresInDays">
              <Select id="expiresInDays" {...register("expiresInDays")}>{[15, 30, 45, 60, 90].map((d) => <option key={d} value={d}>{d} days</option>)}</Select>
            </Field>
          </CardBody>
        </Card>
        <div className="flex flex-col gap-2">
          <Button type="submit" variant="accent" size="lg" loading={isSubmitting && intent === "publish"} disabled={isSubmitting} onClick={() => setIntent("publish")}>Publish job</Button>
          <Button type="submit" variant="secondary" size="lg" loading={isSubmitting && intent === "draft"} disabled={isSubmitting} onClick={() => setIntent("draft")}>Save as draft</Button>
        </div>
      </div>
    </form>
  );
}
