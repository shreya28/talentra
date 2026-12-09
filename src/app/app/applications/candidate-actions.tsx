"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { MoreHorizontal } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";

type Action = { to: "withdrawn" | "joined" | "offer_declined"; label: string; title: string; description: string; tone: "primary" | "danger" };

export function CandidateActions({ id, status }: { id: string; status: string }) {
  const router = useRouter();
  const [pending, setPending] = useState<Action | null>(null);
  const [loading, setLoading] = useState(false);

  const actions: Action[] = [];
  if (status === "offered") {
    actions.push({ to: "joined", label: "Accept offer", title: "Accept this offer?", description: "The employer will be notified that you accept and will join.", tone: "primary" });
    actions.push({ to: "offer_declined", label: "Decline offer", title: "Decline this offer?", description: "This can't be undone. The employer will be notified.", tone: "danger" });
  }
  if (["applied", "shortlisted", "interview", "offered"].includes(status)) {
    actions.push({ to: "withdrawn", label: "Withdraw application", title: "Withdraw your application?", description: "The employer will no longer consider you for this role. This can't be undone.", tone: "danger" });
  }
  if (actions.length === 0) return null;

  async function run() {
    if (!pending) return;
    setLoading(true);
    try {
      await api(`/api/applications/${id}/status`, { method: "PATCH", body: { status: pending.to } });
      toast.success("Application updated");
      setPending(null);
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update application");
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <Menu>
        <MenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label="Application actions"><MoreHorizontal /></Button>
        </MenuTrigger>
        <MenuContent>
          {actions.map((a) => (
            <MenuItem key={a.to} destructive={a.tone === "danger"} onSelect={() => setPending(a)}>{a.label}</MenuItem>
          ))}
        </MenuContent>
      </Menu>
      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.title ?? ""}
        description={pending?.description ?? ""}
        confirmLabel={pending?.label}
        tone={pending?.tone}
        loading={loading}
        onConfirm={run}
      />
    </>
  );
}
