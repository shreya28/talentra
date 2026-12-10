"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { RecruitersDialog } from "./recruiters-dialog";

type Action = "publish" | "pause" | "close" | "reopen";
const BY_STATUS: Record<string, Action[]> = {
  draft: ["publish", "close"],
  published: ["pause", "close"],
  paused: ["publish", "close"],
  expired: ["publish", "close"],
  closed: ["reopen"],
};
const LABEL: Record<Action, string> = { publish: "Publish", pause: "Pause", close: "Close job", reopen: "Reopen as draft" };

export function JobStateMenu({ id, status, title, canAssign = false }: { id: string; status: string; title: string; canAssign?: boolean }) {
  const router = useRouter();
  const [recruiters, setRecruiters] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [loading, setLoading] = useState(false);

  async function run(action: Action) {
    setLoading(true);
    try {
      await api(`/api/employer/jobs/${id}/state`, { method: "POST", body: { action } });
      toast.success(action === "publish" ? "Job published" : action === "close" ? "Job closed" : action === "pause" ? "Job paused" : "Job moved to drafts");
      setConfirmClose(false);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update the job");
    } finally {
      setLoading(false);
    }
  }

  const actions = BY_STATUS[status] ?? [];
  if (!actions.length && !canAssign) return null;
  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${title}`} disabled={loading}><MoreHorizontal /></Button>
        </MenuTrigger>
        <MenuContent>
          {canAssign && <MenuItem onSelect={() => setRecruiters(true)}>Recruiters…</MenuItem>}
          {actions.map((a) => (
            <MenuItem key={a} destructive={a === "close"} onSelect={() => (a === "close" ? setConfirmClose(true) : run(a))}>{LABEL[a]}</MenuItem>
          ))}
        </MenuContent>
      </Menu>
      {recruiters && <RecruitersDialog jobId={id} onClose={() => setRecruiters(false)} />}
      <ConfirmDialog
        open={confirmClose}
        onOpenChange={setConfirmClose}
        title="Close this job?"
        description="It will disappear from the job board and stop accepting applications. Existing applicants stay in your pipeline."
        confirmLabel="Close job"
        tone="danger"
        loading={loading}
        onConfirm={() => run("close")}
      />
    </>
  );
}
