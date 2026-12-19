"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

export function WithdrawOffer({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  async function confirm() {
    setBusy(true);
    try {
      await api(`/api/offers/${id}/withdraw`, { method: "POST" });
      toast.success("Offer withdrawn; the candidate was told");
      setOpen(false);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not withdraw the offer");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>Withdraw</Button>
      <ConfirmDialog open={open} onOpenChange={setOpen} title={`Withdraw the offer to ${name}?`} description="The candidate is told, and their application closes as Cancelled. This can't be undone." confirmLabel="Withdraw offer" tone="danger" loading={busy} onConfirm={confirm} />
    </>
  );
}
