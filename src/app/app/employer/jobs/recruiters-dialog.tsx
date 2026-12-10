"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Skeleton } from "@/components/ui/surface";
import { api, ApiClientError } from "@/lib/api/client";

type Data = {
  title: string;
  assigned: { recruiterId: string; name: string; assignedAt: string; assignedBy: string }[];
  recruiters: { id: string; name: string; title: string | null; openAssignments: number }[];
};

/** Assign the organisation's recruiters to one job. Recruiters see only jobs assigned to them. */
export function RecruitersDialog({ jobId, onClose }: { jobId: string; onClose: () => void }) {
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api<Data>(`/api/employer/jobs/${jobId}/recruiters`).then(setData).catch((e) => toast.error(e instanceof ApiClientError ? e.message : "Could not load recruiters"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [jobId]);

  async function run(fn: () => Promise<unknown>, done: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(done);
      setPick("");
      await load();
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update the assignment");
    } finally {
      setBusy(false);
    }
  }

  const free = data?.recruiters.filter((r) => !data.assigned.some((a) => a.recruiterId === r.id)) ?? [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Recruiters" description={data ? `Who works on ${data.title}. Each recruiter is notified when assigned.` : undefined}>
        {!data ? <Skeleton className="h-24" /> : (
          <div className="space-y-4">
            {data.assigned.length === 0 ? <p className="text-sm text-fg-muted">No recruiters assigned yet.</p> : (
              <ul className="space-y-2">
                {data.assigned.map((a) => (
                  <li key={a.recruiterId} className="flex items-center justify-between gap-3 text-sm">
                    <span>
                      <span className="font-medium text-fg">{a.name}</span>
                      <span className="block text-xs text-fg-muted">Assigned by {a.assignedBy}, {format(new Date(a.assignedAt), "d MMM yyyy")}</span>
                    </span>
                    <Button size="sm" variant="ghost" disabled={busy}
                      onClick={() => run(() => api(`/api/employer/jobs/${jobId}/recruiters/${a.recruiterId}`, { method: "DELETE" }), `${a.name} unassigned`)}>
                      Unassign
                    </Button>
                  </li>
                ))}
              </ul>
            )}
            {data.recruiters.length === 0 ? (
              <p className="text-sm text-fg-muted">Your organisation has no recruiters yet. Invite them from the Company page.</p>
            ) : free.length > 0 && (
              <form className="flex items-end gap-2" onSubmit={(e) => {
                e.preventDefault();
                const r = free.find((x) => x.id === pick);
                if (r) run(() => api(`/api/employer/jobs/${jobId}/recruiters`, { method: "POST", body: { recruiterId: r.id } }), `${r.name} assigned`);
              }}>
                <Field label="Add a recruiter" htmlFor="assign-recruiter" className="flex-1">
                  <Select id="assign-recruiter" value={pick} onChange={(e) => setPick(e.target.value)} required>
                    <option value="">Choose…</option>
                    {free.map((r) => <option key={r.id} value={r.id}>{r.name}{r.title ? `, ${r.title}` : ""} ({r.openAssignments} assigned)</option>)}
                  </Select>
                </Field>
                <Button type="submit" loading={busy} disabled={!pick}>Assign</Button>
              </form>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
