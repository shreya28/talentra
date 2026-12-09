import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { BadgeCheck, Briefcase, Clock, IndianRupee, MapPin } from "lucide-react";
import { Badge } from "@/components/ui/surface";
import { formatMoney } from "@/lib/utils";

export type JobCardData = {
  slug: string;
  title: string;
  salaryMin: unknown;
  salaryMax: unknown;
  currencyCode: string;
  isSalaryVisible: boolean;
  experienceMinMonths: number;
  experienceMaxMonths: number | null;
  publishedAt: Date | null;
  organisation: { name: string; verificationStatus: string };
  city: { name: string } | null;
  workType: { name: string };
  employmentType: { name: string };
  skills: { skill: { name: string } }[];
};

export function salaryRange(j: Pick<JobCardData, "salaryMin" | "salaryMax" | "currencyCode" | "isSalaryVisible">) {
  if (!j.isSalaryVisible || (j.salaryMin == null && j.salaryMax == null)) return "Not disclosed";
  const min = j.salaryMin != null ? formatMoney(String(j.salaryMin), j.currencyCode, true) : null;
  const max = j.salaryMax != null ? formatMoney(String(j.salaryMax), j.currencyCode, true) : null;
  return min && max ? `${min} – ${max}` : (min ?? max)!;
}

export function experienceRange(min: number, max: number | null) {
  const a = Math.floor(min / 12);
  if (max == null) return `${a}+ yrs`;
  return `${a}–${Math.floor(max / 12)} yrs`;
}

export function JobCard({ job }: { job: JobCardData }) {
  return (
    <Link
      href={`/app/jobs/${job.slug}`}
      className="group block rounded-lg border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow] hover:border-ink-300 hover:shadow-sm"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-[15px] font-semibold text-fg group-hover:text-brand-700">{job.title}</h3>
          <p className="mt-0.5 flex items-center gap-1 text-[13px] text-fg-muted">
            {job.organisation.name}
            {job.organisation.verificationStatus === "verified" && <BadgeCheck className="size-3.5 text-brand-600" aria-label="Verified employer" />}
          </p>
        </div>
        <Badge tone="neutral">{job.workType.name}</Badge>
      </div>
      <dl className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[13px] text-ink-600">
        <div className="flex items-center gap-1.5"><MapPin className="size-3.5 text-ink-400" /><dt className="sr-only">Location</dt><dd>{job.city?.name ?? "Remote"}</dd></div>
        <div className="flex items-center gap-1.5"><Briefcase className="size-3.5 text-ink-400" /><dt className="sr-only">Experience</dt><dd>{experienceRange(job.experienceMinMonths, job.experienceMaxMonths)}</dd></div>
        <div className="flex items-center gap-1.5"><IndianRupee className="size-3.5 text-ink-400" /><dt className="sr-only">Salary</dt><dd className="tabular">{salaryRange(job)}</dd></div>
      </dl>
      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {job.skills.slice(0, 4).map((s) => (
            <span key={s.skill.name} className="rounded-xs bg-ink-100 px-1.5 py-0.5 text-2xs text-ink-600">{s.skill.name}</span>
          ))}
        </div>
        {job.publishedAt && (
          <span className="flex shrink-0 items-center gap-1 text-xs text-fg-subtle">
            <Clock className="size-3" />
            {formatDistanceToNow(job.publishedAt, { addSuffix: true })}
          </span>
        )}
      </div>
    </Link>
  );
}
