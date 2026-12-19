"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { api, ApiClientError } from "@/lib/api/client";

type Props = { institutions: { id: string; name: string }[]; current: { institutionId: string | null; institutionName: string | null; enrolmentNumber: string | null; graduationYear: number | null } };

/** Lets a student share their profile with their college's placement cell, or stop sharing. */
export function PlacementCell({ institutions, current }: Props) {
  const router = useRouter();
  const [f, setF] = useState({ institutionId: current.institutionId ?? "", enrolmentNumber: current.enrolmentNumber ?? "", graduationYear: current.graduationYear ? String(current.graduationYear) : "" });
  const [busy, setBusy] = useState(false);
  async function save(institutionId: string | null) {
    setBusy(true);
    try {
      await api("/api/me/institution", { method: "PUT", body: { institutionId, enrolmentNumber: f.enrolmentNumber, graduationYear: f.graduationYear ? Number(f.graduationYear) : undefined } });
      toast.success(institutionId ? "Linked to your placement cell" : "Placement cell link removed");
      router.refresh();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not save");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card>
      <CardHeader title="Placement cell" description="Linking shares your profile and applications with your college's placement officers." />
      <CardBody>
        {current.institutionId ? (
          <div className="space-y-2 text-[13px]">
            <p>Linked to <span className="font-medium">{current.institutionName}</span>{current.enrolmentNumber ? ` (${current.enrolmentNumber})` : ""}{current.graduationYear ? `, graduating ${current.graduationYear}` : ""}.</p>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => save(null)}>Stop sharing</Button>
          </div>
        ) : institutions.length === 0 ? (
          <p className="text-[13px] text-fg-muted">No institution is on Talentra yet.</p>
        ) : (
          <form onSubmit={(e) => { e.preventDefault(); save(f.institutionId); }} className="space-y-3">
            <Field label="Institution" htmlFor="pc-i"><Select id="pc-i" value={f.institutionId} onChange={(e) => setF({ ...f, institutionId: e.target.value })} required><option value="">Choose…</option>{institutions.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}</Select></Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Enrolment no." htmlFor="pc-e"><Input id="pc-e" value={f.enrolmentNumber} onChange={(e) => setF({ ...f, enrolmentNumber: e.target.value })} maxLength={40} /></Field>
              <Field label="Graduating" htmlFor="pc-y"><Input id="pc-y" type="number" min={1990} max={2040} value={f.graduationYear} onChange={(e) => setF({ ...f, graduationYear: e.target.value })} /></Field>
            </div>
            <Button size="sm" type="submit" disabled={busy || !f.institutionId}>Link</Button>
          </form>
        )}
      </CardBody>
    </Card>
  );
}
