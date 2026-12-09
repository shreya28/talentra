"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, format } from "date-fns";
import { Laptop, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card, CardHeader, EmptyState, Skeleton } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlay";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { api, ApiClientError } from "@/lib/api/client";

type Security = {
  sessions: { id: string; createdAt: string; lastSeenAt: string; ipAddress: string | null; device: { label: string } | null; current: boolean }[];
  devices: { id: string; label: string; firstSeenAt: string; lastSeenAt: string }[];
  logins: { id: string; succeeded: boolean; reason: string | null; ipAddress: string | null; createdAt: string }[];
};

export function SecurityPanel() {
  const qc = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ["security"], queryFn: () => api<Security>("/api/me/security") });
  const [pending, setPending] = useState<{ kind: "session" | "device"; id: string; label: string } | null>(null);

  const revoke = useMutation({
    mutationFn: (p: { kind: "session" | "device"; id: string }) => api(`/api/me/${p.kind === "session" ? "sessions" : "devices"}/${p.id}`, { method: "DELETE" }),
    onSuccess: (_d, p) => {
      toast.success(p.kind === "session" ? "Session ended" : "Device removed");
      setPending(null);
      qc.invalidateQueries({ queryKey: ["security"] });
    },
    onError: (e) => toast.error(e instanceof ApiClientError ? e.message : "Something went wrong"),
  });

  if (isPending) return <div className="space-y-4"><Skeleton className="h-48" /><Skeleton className="h-48" /></div>;
  if (isError) return <Card><EmptyState title="Couldn't load security settings" action={<Button size="sm" variant="secondary" onClick={() => refetch()}>Retry</Button>} /></Card>;

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader title="Active sessions" description="Browsers where you are currently signed in." />
        <Table>
          <THead><tr><TH>Device</TH><TH>IP address</TH><TH>Signed in</TH><TH>Last active</TH><TH className="w-0" /></tr></THead>
          <tbody>
            {data.sessions.map((s) => (
              <TR key={s.id}>
                <TD className="font-medium text-fg">
                  {s.device?.label ?? "Unknown device"} {s.current && <Badge tone="success" className="ml-1.5">This session</Badge>}
                </TD>
                <TD className="tabular">{s.ipAddress ?? "—"}</TD>
                <TD>{format(new Date(s.createdAt), "d MMM yyyy, HH:mm")}</TD>
                <TD>{formatDistanceToNow(new Date(s.lastSeenAt), { addSuffix: true })}</TD>
                <TD>
                  {!s.current && (
                    <Button variant="ghost" size="sm" onClick={() => setPending({ kind: "session", id: s.id, label: s.device?.label ?? "this session" })}>
                      <LogOut /> End
                    </Button>
                  )}
                </TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>

      <Card>
        <CardHeader title="Registered devices" description="Your plan limits how many devices can be used. Remove old devices to free a slot." />
        {data.devices.length === 0 ? (
          <EmptyState icon={<Laptop />} title="No devices" />
        ) : (
          <ul className="divide-y divide-line">
            {data.devices.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-4 px-5 py-3">
                <div className="flex items-center gap-3">
                  <Laptop className="size-4 text-ink-400" />
                  <div>
                    <p className="text-sm font-medium">{d.label}</p>
                    <p className="text-xs text-fg-muted">First used {format(new Date(d.firstSeenAt), "d MMM yyyy")} · last active {formatDistanceToNow(new Date(d.lastSeenAt), { addSuffix: true })}</p>
                  </div>
                </div>
                <Button variant="ghost" size="sm" onClick={() => setPending({ kind: "device", id: d.id, label: d.label })}>Remove</Button>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Recent sign-in activity" />
        <Table>
          <THead><tr><TH>When</TH><TH>Result</TH><TH>IP address</TH></tr></THead>
          <tbody>
            {data.logins.map((l) => (
              <TR key={l.id}>
                <TD>{format(new Date(l.createdAt), "d MMM yyyy, HH:mm")}</TD>
                <TD>{l.succeeded ? <Badge tone="success">Signed in</Badge> : <Badge tone="danger">Failed{l.reason === "bad_password" ? " · wrong password" : ""}</Badge>}</TD>
                <TD className="tabular">{l.ipAddress ?? "—"}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>

      <ConfirmDialog
        open={!!pending}
        onOpenChange={(o) => !o && setPending(null)}
        title={pending?.kind === "device" ? "Remove this device?" : "End this session?"}
        description={pending?.kind === "device" ? `${pending.label} will be signed out everywhere and must sign in again.` : `${pending?.label} will be signed out immediately.`}
        confirmLabel={pending?.kind === "device" ? "Remove device" : "End session"}
        tone="danger"
        loading={revoke.isPending}
        onConfirm={() => pending && revoke.mutate(pending)}
      />
    </div>
  );
}
