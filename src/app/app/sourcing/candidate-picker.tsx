"use client";

import { useEffect, useState } from "react";
import { Input } from "@/components/ui/form-controls";
import { api } from "@/lib/api/client";
import { experienceLabel } from "@/lib/utils";

export type Pick = { id: string; name: string; headline: string | null; city: string | null; experienceMonths: number };

/** Searches candidates who accept contact. Single or multiple choice. */
export function CandidatePicker({ multiple, selected, onChange }: { multiple: boolean; selected: Pick[]; onChange: (p: Pick[]) => void }) {
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Pick[]>([]);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const t = setTimeout(() => {
      setLoading(true);
      api<Pick[]>(`/api/outreach/candidates?q=${encodeURIComponent(q)}`).then(setRows).catch(() => setRows([])).finally(() => setLoading(false));
    }, 250);
    return () => clearTimeout(t);
  }, [q]);
  const isOn = (id: string) => selected.some((s) => s.id === id);
  const toggle = (p: Pick) => onChange(isOn(p.id) ? selected.filter((s) => s.id !== p.id) : multiple ? [...selected, p] : [p]);
  return (
    <div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name, title or skill" aria-label="Search candidates" />
      <p className="mt-1 text-xs text-fg-muted">Only candidates who allow contact from recruiters are listed.{multiple && selected.length > 0 && ` ${selected.length} chosen.`}</p>
      <ul className="mt-2 max-h-56 divide-y divide-line overflow-y-auto rounded-md border border-line">
        {loading && rows.length === 0 && <li className="px-3 py-2 text-xs text-fg-muted">Searching…</li>}
        {!loading && rows.length === 0 && <li className="px-3 py-2 text-xs text-fg-muted">No candidates found.</li>}
        {rows.map((p) => (
          <li key={p.id}>
            <label className="flex cursor-pointer items-start gap-2 px-3 py-2 hover:bg-ink-50">
              <input type={multiple ? "checkbox" : "radio"} name="candidate" checked={isOn(p.id)} onChange={() => toggle(p)} className="mt-1 accent-brand-600" />
              <span className="min-w-0"><span className="block text-[13px] font-medium">{p.name}</span><span className="block truncate text-xs text-fg-muted">{p.headline ?? "—"} · {p.city ?? "—"} · {experienceLabel(p.experienceMonths)}</span></span>
            </label>
          </li>
        ))}
      </ul>
    </div>
  );
}
