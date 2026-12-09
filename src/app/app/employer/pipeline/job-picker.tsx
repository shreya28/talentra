"use client";

import { useRouter } from "next/navigation";
import { Select } from "@/components/ui/form-controls";

export function JobPicker({ jobs, selected }: { jobs: { id: string; title: string; count: number; status: string }[]; selected: string }) {
  const router = useRouter();
  return (
    <div className="w-full sm:w-80">
      <label htmlFor="job-picker" className="sr-only">Job</label>
      <Select id="job-picker" value={selected} onChange={(e) => router.push(`/app/employer/pipeline?job=${e.target.value}`)}>
        {jobs.map((j) => (
          <option key={j.id} value={j.id}>
            {j.title} · {j.count} applicant{j.count === 1 ? "" : "s"}{j.status !== "published" ? ` (${j.status})` : ""}
          </option>
        ))}
      </Select>
    </div>
  );
}
