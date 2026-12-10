"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field, Select, Textarea } from "@/components/ui/form-controls";
import { Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

/** A platform administrator's verification decision, with the note the organisation will see. */
export function VerificationDecision({ id, name }: { id: string; name: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [decision, setDecision] = useState<"verified" | "rejected">("verified");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api(`/api/admin/organisations/${id}/verification`, { method: "POST", body: { decision, note } });
      toast.success(decision === "verified" ? `${name} verified` : `${name} not verified`);
      setOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof ApiClientError ? err.message : "Could not record the decision");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>Decide</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title={`Verify ${name}?`} description="Check the legal name and GSTIN or CIN against the public registry before deciding. The note is shown to the organisation's administrators.">
          <form onSubmit={submit} className="space-y-3">
            <Field label="Decision" htmlFor="v-decision">
              <Select id="v-decision" value={decision} onChange={(e) => setDecision(e.target.value as "verified" | "rejected")}>
                <option value="verified">Verified</option>
                <option value="rejected">Not verified</option>
              </Select>
            </Field>
            <Field label="Note" htmlFor="v-note" hint="What was checked, or what is missing.">
              <Textarea id="v-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} required minLength={5} maxLength={500} />
            </Field>
            <Button type="submit" loading={busy} variant={decision === "verified" ? "primary" : "danger"}>Record decision</Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
