"use client";

import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { formatDistanceToNow, format } from "date-fns";
import { KeyRound, Laptop, LogOut } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card, CardHeader, EmptyState, Skeleton } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/overlay";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { api, ApiClientError } from "@/lib/api/client";
import { GoogleButton, GoogleNotice } from "@/components/auth/google-button";

type Security = {
  sessions: { id: string; createdAt: string; lastSeenAt: string; ipAddress: string | null; device: { label: string } | null; current: boolean }[];
  devices: { id: string; label: string; firstSeenAt: string; lastSeenAt: string }[];
  logins: { id: string; succeeded: boolean; reason: string | null; ipAddress: string | null; createdAt: string }[];
  signInMethods: { hasPassword: boolean; googleAvailable: boolean; google: { email: string; createdAt: string; lastUsedAt: string | null } | null };
};

export function SecurityPanel({ googleCode }: { googleCode?: string }) {
  const qc = useQueryClient();
  const { data, isPending, isError, refetch } = useQuery({ queryKey: ["security"], queryFn: () => api<Security>("/api/me/security") });
  const [pending, setPending] = useState<{ kind: "session" | "device"; id: string; label: string } | null>(null);
  const [confirmUnlink, setConfirmUnlink] = useState(false);
  const unlink = useMutation({
    mutationFn: () => api("/api/me/identities/google", { method: "DELETE" }),
    onSuccess: () => {
      toast.success("Google account unlinked");
      setConfirmUnlink(false);
      qc.invalidateQueries({ queryKey: ["security"] });
    },
    onError: (e) => toast.error(e instanceof ApiClientError ? e.message : "Something went wrong"),
  });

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
      <GoogleNotice code={googleCode} />
      <Card>
        <CardHeader title="Sign-in methods" description="Ways you can sign in to this account." />
        <ul className="divide-y divide-line">
          <li className="flex items-center justify-between gap-4 px-5 py-3">
            <div className="flex items-center gap-3">
              <KeyRound className="size-4 text-ink-400" />
              <div>
                <p className="text-sm font-medium">Password</p>
                <p className="text-xs text-fg-muted">{data.signInMethods.hasPassword ? "Set" : "Not set: this account was created with Google"}</p>
              </div>
            </div>
          </li>
          {(data.signInMethods.google || data.signInMethods.googleAvailable) && (
            <li className="flex items-center justify-between gap-4 px-5 py-3">
              <div>
                <p className="text-sm font-medium">Google</p>
                <p className="text-xs text-fg-muted">
                  {data.signInMethods.google
                    ? `Linked to ${data.signInMethods.google.email} · ${data.signInMethods.google.lastUsedAt ? `last used ${formatDistanceToNow(new Date(data.signInMethods.google.lastUsedAt), { addSuffix: true })}` : `linked ${format(new Date(data.signInMethods.google.createdAt), "d MMM yyyy")}`}`
                    : "Not linked. Link it to sign in with one click."}
                </p>
              </div>
              {data.signInMethods.google ? (
                data.signInMethods.hasPassword && <Button variant="ghost" size="sm" onClick={() => setConfirmUnlink(true)}>Unlink</Button>
              ) : (
                <div className="w-52"><GoogleButton label="Link Google" payload={() => ({ intent: "link" })} onError={(m) => toast.error(m)} className="h-9" /></div>
              )}
            </li>
          )}
        </ul>
      </Card>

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
                <TD>{l.succeeded ? <Badge tone="success">Signed in{l.reason === "google" ? " · Google" : ""}</Badge> : <Badge tone="danger">Failed{l.reason === "bad_password" ? " · wrong password" : l.reason?.startsWith("google") ? " · Google" : ""}</Badge>}</TD>
                <TD className="tabular">{l.ipAddress ?? "—"}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
      </Card>

      <ConfirmDialog
        open={confirmUnlink}
        onOpenChange={setConfirmUnlink}
        title="Unlink Google?"
        description="You will no longer be able to sign in with Google. You can still sign in with your password, and link Google again at any time."
        confirmLabel="Unlink Google"
        tone="danger"
        loading={unlink.isPending}
        onConfirm={() => unlink.mutate()}
      />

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
