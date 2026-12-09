"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { Field, Textarea } from "@/components/ui/form-controls";
import { api, ApiClientError } from "@/lib/api/client";

export function UserStatusAction({ id, name, status }: { id: string; name: string; status: "active" | "suspended" }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string>();
  const [loading, setLoading] = useState(false);
  const next = status === "active" ? "suspended" : "active";

  async function submit() {
    if (reason.trim().length < 5) { setError("Give a reason (5+ characters)"); return; }
    setLoading(true);
    try {
      await api(`/api/admin/users/${id}/status`, { method: "PATCH", body: { status: next, reason } });
      toast.success(next === "suspended" ? `${name} suspended and signed out` : `${name} reactivated`);
      setOpen(false); setReason("");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update user");
    } finally { setLoading(false); }
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <Button variant="ghost" size="sm" aria-label={`${next === "suspended" ? "Suspend" : "Reactivate"} ${name}`} onClick={() => setOpen(true)} className={next === "suspended" ? "text-danger-700" : undefined}>
        {next === "suspended" ? "Suspend" : "Reactivate"}
      </Button>
      <DialogContent
        title={next === "suspended" ? `Suspend ${name}?` : `Reactivate ${name}?`}
        description={next === "suspended" ? "They will be signed out everywhere and cannot sign in until reactivated. This is recorded in the audit trail." : "They will be able to sign in again. This is recorded in the audit trail."}
        footer={<><Button variant="secondary" onClick={() => setOpen(false)}>Cancel</Button><Button variant={next === "suspended" ? "danger" : "primary"} loading={loading} onClick={submit}>{next === "suspended" ? "Suspend account" : "Reactivate"}</Button></>}
      >
        <Field label="Reason" htmlFor={`reason-${id}`} error={error} required>
          <Textarea id={`reason-${id}`} rows={3} value={reason} onChange={(e) => { setReason(e.target.value); setError(undefined); }} />
        </Field>
      </DialogContent>
    </Dialog>
  );
}
