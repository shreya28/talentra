"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { Copy, MapPin, Plus, ShieldCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Badge, Card, CardBody, CardHeader } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { ConfirmDialog, Dialog, DialogContent } from "@/components/ui/overlay";
import { api, ApiClientError } from "@/lib/api/client";
import { SIZE_BANDS, type MemberRole } from "@/lib/validation/organisations";
import type { getOrganisation } from "@/server/organisations";

type Org = Awaited<ReturnType<typeof getOrganisation>>;
type Option = { id: string; label?: string; name?: string };
const msg = (e: unknown, f: string) => (e instanceof ApiClientError ? e.message : f);

const VERIFICATION = {
  unverified: { label: "Not verified", tone: "neutral" },
  pending: { label: "Verification pending", tone: "warning" },
  verified: { label: "Verified", tone: "success" },
  rejected: { label: "Not verified", tone: "danger" },
} as const;

export function OrganisationWorkspace({ org, currentUserId, cities, industries, roleLabels }: {
  org: Org; currentUserId: string; cities: Option[]; industries: Option[]; roleLabels: Record<MemberRole, string>;
}) {
  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="space-y-6">
        <ProfileCard org={org} industries={industries} />
        <TeamCard org={org} currentUserId={currentUserId} roleLabels={roleLabels} />
      </div>
      <div className="space-y-6">
        <VerificationCard org={org} />
        <LocationsCard org={org} cities={cities} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------------------- profile
function ProfileCard({ org, industries }: { org: Org; industries: Option[] }) {
  const router = useRouter();
  const [form, setForm] = useState({
    name: org.name, legalName: org.legalName ?? "", website: org.website ?? "", description: org.description ?? "",
    sizeBand: org.sizeBand ?? "", industryId: org.industryId ?? "", taxIdentifier: org.taxIdentifier ?? "", registrationNumber: org.registrationNumber ?? "",
  });
  const [saving, setSaving] = useState(false);
  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setForm({ ...form, [k]: e.target.value });
  const ro = !org.canManage;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api<{ reverify: boolean }>(`/api/organisations/${org.id}`, {
        method: "PATCH",
        body: { ...form, sizeBand: form.sizeBand || null, industryId: form.industryId || null },
      });
      toast.success(r.reverify ? "Saved. The legal details changed, so verification is pending again." : "Organisation details saved");
      router.refresh();
    } catch (err) {
      toast.error(msg(err, "Could not save"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Profile" description="Shown to candidates on your jobs. Legal details are used only for verification." />
      <CardBody>
        <form onSubmit={save} className="grid gap-4 sm:grid-cols-2">
          <Field label="Display name" htmlFor="org-name"><Input id="org-name" value={form.name} onChange={set("name")} required minLength={2} maxLength={200} disabled={ro} /></Field>
          <Field label="Legal name" htmlFor="org-legal"><Input id="org-legal" value={form.legalName} onChange={set("legalName")} maxLength={250} disabled={ro} /></Field>
          <Field label="Website" htmlFor="org-web"><Input id="org-web" type="url" placeholder="https://" value={form.website} onChange={set("website")} maxLength={300} disabled={ro} /></Field>
          <Field label="Industry" htmlFor="org-industry">
            <Select id="org-industry" value={form.industryId} onChange={set("industryId")} disabled={ro}>
              <option value="">Not set</option>
              {industries.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
            </Select>
          </Field>
          <Field label="Size" htmlFor="org-size">
            <Select id="org-size" value={form.sizeBand} onChange={set("sizeBand")} disabled={ro}>
              <option value="">Not set</option>
              {SIZE_BANDS.map((b) => <option key={b} value={b}>{b} people</option>)}
            </Select>
          </Field>
          <div />
          <Field label="GSTIN" htmlFor="org-gstin" hint="15 characters"><Input id="org-gstin" value={form.taxIdentifier} onChange={set("taxIdentifier")} maxLength={15} className="uppercase" disabled={ro} /></Field>
          <Field label="CIN" htmlFor="org-cin" hint="21 characters"><Input id="org-cin" value={form.registrationNumber} onChange={set("registrationNumber")} maxLength={21} className="uppercase" disabled={ro} /></Field>
          <Field label="About" htmlFor="org-about" className="sm:col-span-2"><Textarea id="org-about" rows={4} value={form.description} onChange={set("description")} maxLength={4000} disabled={ro} /></Field>
          {!ro && <div className="sm:col-span-2"><Button type="submit" loading={saving}>Save changes</Button></div>}
        </form>
      </CardBody>
    </Card>
  );
}

// ----------------------------------------------------------------------------------- verification
function VerificationCard({ org }: { org: Org }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const v = VERIFICATION[org.verificationStatus];

  async function request() {
    setBusy(true);
    try {
      await api(`/api/organisations/${org.id}/verification`, { method: "POST" });
      toast.success("Verification requested. The Talentra team reviews the details you provided.");
      router.refresh();
    } catch (e) {
      toast.error(msg(e, "Could not request verification"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title="Verification" action={<Badge tone={v.tone}><ShieldCheck className="size-3.5" aria-hidden /> {v.label}</Badge>} />
      <CardBody className="space-y-3 text-sm">
        <p className="text-fg-muted">
          A person on the Talentra team checks the legal name and GSTIN or CIN against public registries. Nothing is verified automatically.
        </p>
        {org.verificationNote && (
          <p className="rounded-md bg-ink-50 px-3 py-2">
            <span className="font-medium">Reviewer note{org.verificationDecidedAt ? `, ${format(new Date(org.verificationDecidedAt), "d MMM yyyy")}` : ""}:</span> {org.verificationNote}
          </p>
        )}
        {org.canManage && (org.verificationStatus === "unverified" || org.verificationStatus === "rejected") && (
          <Button size="sm" variant="secondary" onClick={request} loading={busy}>Request verification</Button>
        )}
      </CardBody>
    </Card>
  );
}

// -------------------------------------------------------------------------------------- locations
function LocationsCard({ org, cities }: { org: Org; cities: Option[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Org["locations"][number] | "new" | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);

  async function remove() {
    try {
      await api(`/api/organisations/${org.id}/locations/${removing}`, { method: "DELETE" });
      toast.success("Office removed");
      setRemoving(null);
      router.refresh();
    } catch (e) {
      toast.error(msg(e, "Could not remove the office"));
    }
  }

  return (
    <Card>
      <CardHeader title="Offices" action={org.canManage && <Button size="sm" variant="secondary" onClick={() => setEditing("new")}><Plus /> Add</Button>} />
      <CardBody className="space-y-3">
        {org.locations.length === 0 && <p className="text-sm text-fg-muted">No offices added yet.</p>}
        {org.locations.map((l) => (
          <div key={l.id} className="flex items-start justify-between gap-3 text-sm">
            <div className="flex gap-2">
              <MapPin className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-hidden />
              <div>
                <p className="font-medium text-fg">{l.label}{l.isHeadquarters && <Badge tone="brand" className="ml-2">Headquarters</Badge>}</p>
                <p className="text-fg-muted">{[l.addressLine1, l.addressLine2, l.city.name, l.city.state.name, l.postalCode].filter(Boolean).join(", ")}</p>
              </div>
            </div>
            {org.canManage && (
              <div className="flex shrink-0 gap-1">
                <Button size="sm" variant="ghost" onClick={() => setEditing(l)}>Edit</Button>
                <Button size="sm" variant="ghost" onClick={() => setRemoving(l.id)}>Remove</Button>
              </div>
            )}
          </div>
        ))}
      </CardBody>
      {editing && <LocationDialog orgId={org.id} cities={cities} location={editing === "new" ? null : editing} onClose={() => setEditing(null)} />}
      <ConfirmDialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)} title="Remove this office?" description="Jobs keep their own city, so nothing else changes." confirmLabel="Remove" tone="danger" onConfirm={remove} />
    </Card>
  );
}

function LocationDialog({ orgId, cities, location, onClose }: { orgId: string; cities: Option[]; location: Org["locations"][number] | null; onClose: () => void }) {
  const router = useRouter();
  const [f, setF] = useState({
    label: location?.label ?? "", addressLine1: location?.addressLine1 ?? "", addressLine2: location?.addressLine2 ?? "",
    cityId: location?.cityId ?? "", postalCode: location?.postalCode ?? "", isHeadquarters: location?.isHeadquarters ?? false,
  });
  const [saving, setSaving] = useState(false);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api(location ? `/api/organisations/${orgId}/locations/${location.id}` : `/api/organisations/${orgId}/locations`, { method: location ? "PATCH" : "POST", body: f });
      toast.success("Office saved");
      onClose();
      router.refresh();
    } catch (err) {
      toast.error(msg(err, "Could not save the office"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={location ? "Edit office" : "Add office"}>
        <form onSubmit={save} className="space-y-3">
          <Field label="Name" htmlFor="loc-label"><Input id="loc-label" value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} required minLength={2} maxLength={120} placeholder="e.g. Chennai office" /></Field>
          <Field label="Address line 1" htmlFor="loc-a1"><Input id="loc-a1" value={f.addressLine1} onChange={(e) => setF({ ...f, addressLine1: e.target.value })} maxLength={200} /></Field>
          <Field label="Address line 2" htmlFor="loc-a2"><Input id="loc-a2" value={f.addressLine2} onChange={(e) => setF({ ...f, addressLine2: e.target.value })} maxLength={200} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="City" htmlFor="loc-city">
              <Select id="loc-city" value={f.cityId} onChange={(e) => setF({ ...f, cityId: e.target.value })} required>
                <option value="">Choose…</option>
                {cities.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </Select>
            </Field>
            <Field label="PIN code" htmlFor="loc-pin"><Input id="loc-pin" inputMode="numeric" value={f.postalCode} onChange={(e) => setF({ ...f, postalCode: e.target.value })} maxLength={6} /></Field>
          </div>
          <label className="flex items-center gap-2 text-sm"><Checkbox checked={f.isHeadquarters} onChange={(e) => setF({ ...f, isHeadquarters: e.target.checked })} /> Headquarters</label>
          <Button type="submit" loading={saving}>Save office</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ------------------------------------------------------------------------------------------- team
function TeamCard({ org, currentUserId, roleLabels }: { org: Org; currentUserId: string; roleLabels: Record<MemberRole, string> }) {
  const router = useRouter();
  const [inviting, setInviting] = useState(false);
  const [link, setLink] = useState<string | null>(null);
  const [removing, setRemoving] = useState<Org["members"][number] | null>(null);

  async function change(memberId: string, body: Record<string, unknown>, done: string) {
    try {
      const r = await api<{ removedAssignments: number }>(`/api/organisations/${org.id}/members/${memberId}`, { method: "PATCH", body });
      toast.success(r.removedAssignments ? `${done}. ${r.removedAssignments} job assignment${r.removedAssignments > 1 ? "s" : ""} removed.` : done);
      setRemoving(null);
      router.refresh();
    } catch (e) {
      toast.error(msg(e, "Could not update the member"));
    }
  }

  async function revoke(id: string) {
    try {
      await api(`/api/organisations/${org.id}/invitations/${id}`, { method: "DELETE" });
      toast.success("Invitation revoked");
      router.refresh();
    } catch (e) {
      toast.error(msg(e, "Could not revoke the invitation"));
    }
  }

  const active = org.members.filter((m) => m.isActive);
  const former = org.members.filter((m) => !m.isActive);

  return (
    <Card>
      <CardHeader
        title="Team"
        description={`${active.length} active member${active.length === 1 ? "" : "s"} · ${org._count.jobs} job${org._count.jobs === 1 ? "" : "s"}`}
        action={org.canManage && <Button size="sm" onClick={() => setInviting(true)}><UserPlus /> Invite</Button>}
      />
      <CardBody className="space-y-5">
        <Table>
          <THead><tr><TH>Name</TH><TH>Role</TH><TH>Joined</TH><TH className="text-right">Job assignments</TH>{org.canManage && <TH className="w-0" />}</tr></THead>
          <tbody>
            {active.map((m) => (
              <TR key={m.id}>
                <TD>
                  <p className="font-medium text-fg">{m.user.fullName}{m.user.id === currentUserId && <span className="text-fg-subtle"> (you)</span>}</p>
                  <p className="text-xs text-fg-muted">{[m.title, m.user.email].filter(Boolean).join(" · ")}</p>
                </TD>
                <TD>
                  {org.canManage && m.user.id !== currentUserId ? (
                    <Select aria-label={`Role for ${m.user.fullName}`} value={m.memberRole} className="h-8 w-48"
                      onChange={(e) => change(m.id, { memberRole: e.target.value }, `${m.user.fullName} is now ${roleLabels[e.target.value as MemberRole].toLowerCase()}`)}>
                      {org.positions.map((p) => <option key={p} value={p}>{roleLabels[p]}</option>)}
                    </Select>
                  ) : roleLabels[m.memberRole as MemberRole]}
                </TD>
                <TD className="whitespace-nowrap">{format(new Date(m.joinedAt), "d MMM yyyy")}</TD>
                <TD className="text-right tabular-nums">{m.memberRole === "recruiter" ? m.user._count.recruiterAssignments : "—"}</TD>
                {org.canManage && <TD>{m.user.id !== currentUserId && <Button size="sm" variant="ghost" onClick={() => setRemoving(m)}>Remove</Button>}</TD>}
              </TR>
            ))}
          </tbody>
        </Table>

        {org.canManage && org.invitations.length > 0 && (
          <section aria-label="Open invitations" className="space-y-2">
            <h3 className="text-sm font-medium text-fg">Open invitations</h3>
            {org.invitations.map((i) => (
              <div key={i.id} className="flex items-center justify-between gap-3 rounded-md border border-line px-3 py-2 text-sm">
                <div>
                  <p className="text-fg">{i.email} · {roleLabels[i.memberRole as MemberRole]}</p>
                  <p className="text-xs text-fg-muted">
                    Invited by {i.invitedBy.fullName} · {i.expired ? <span className="text-danger-700">expired</span> : `expires ${format(new Date(i.expiresAt), "d MMM yyyy")}`}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => revoke(i.id)}>Revoke</Button>
              </div>
            ))}
          </section>
        )}

        {org.canManage && former.length > 0 && (
          <details className="text-sm">
            <summary className="cursor-pointer text-fg-muted">Former members ({former.length})</summary>
            <ul className="mt-2 space-y-1">
              {former.map((m) => (
                <li key={m.id} className="flex items-center justify-between">
                  <span>{m.user.fullName} · {roleLabels[m.memberRole as MemberRole]}</span>
                  <Button size="sm" variant="ghost" onClick={() => change(m.id, { isActive: true }, `${m.user.fullName} restored`)}>Restore</Button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </CardBody>

      {inviting && <InviteDialog org={org} roleLabels={roleLabels} onClose={() => setInviting(false)} onInvited={(path) => { setInviting(false); setLink(`${window.location.origin}${path}`); router.refresh(); }} />}
      {link && (
        <Dialog open onOpenChange={(o) => !o && setLink(null)}>
          <DialogContent title="Share the invitation link" description="Email delivery is not set up yet, so send this link to the person yourself. It works once, for 7 days, and is shown only now.">
            <div className="flex gap-2">
              <Input readOnly value={link} aria-label="Invitation link" onFocus={(e) => e.target.select()} />
              <Button variant="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copied"))}><Copy /> Copy</Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={`Remove ${removing?.user.fullName ?? "this member"}?`}
        description="They are signed out at once, lose access to the organisation's jobs and candidates, their licence seat is released and their job assignments are removed. You can restore them later."
        confirmLabel="Remove"
        tone="danger"
        onConfirm={() => removing && change(removing.id, { isActive: false }, `${removing.user.fullName} removed`)}
      />
    </Card>
  );
}

function InviteDialog({ org, roleLabels, onClose, onInvited }: { org: Org; roleLabels: Record<MemberRole, string>; onClose: () => void; onInvited: (path: string) => void }) {
  const [f, setF] = useState({ email: "", memberRole: org.positions.includes("recruiter") ? "recruiter" : org.positions[0], title: "" });
  const [saving, setSaving] = useState(false);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const r = await api<{ path: string }>(`/api/organisations/${org.id}/invitations`, { method: "POST", body: f });
      onInvited(r.path);
    } catch (err) {
      toast.error(msg(err, "Could not create the invitation"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Invite a team member" description="They join with the role you choose. Recruiters see only the jobs assigned to them.">
        <form onSubmit={send} className="space-y-3">
          <Field label="Work email" htmlFor="inv-email"><Input id="inv-email" type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} required maxLength={254} /></Field>
          <Field label="Role" htmlFor="inv-role">
            <Select id="inv-role" value={f.memberRole} onChange={(e) => setF({ ...f, memberRole: e.target.value as MemberRole })}>
              {org.positions.map((p) => <option key={p} value={p}>{roleLabels[p]}</option>)}
            </Select>
          </Field>
          <Field label="Job title (optional)" htmlFor="inv-title"><Input id="inv-title" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} maxLength={120} /></Field>
          <Button type="submit" loading={saving}>Create invitation</Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
