"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

export function DownloadProfile({ id, name }: { id: string; name: string }) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      const r = await api<{ creditsConsumed: number }>(`/api/candidates/${id}/download`, { method: "POST" });
      toast.success(r.creditsConsumed ? "Downloaded: 1 credit used" : "Downloaded again within 30 days: no credit used");
      setOpen(false);
      window.open(`/app/candidates/${id}/print`, "_blank", "noopener");
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not download the profile");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}><Download />Download profile</Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={`Download ${name}'s profile?`} description="This uses one profile download from your plan, unless your company downloaded this profile in the last 30 days. The candidate is told that your company downloaded it." confirmLabel="Download" loading={busy} onConfirm={confirm} />
    </>
  );
}
