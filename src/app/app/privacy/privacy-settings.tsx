"use client";

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/surface";
import { Checkbox } from "@/components/ui/form-controls";
import { api, ApiClientError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

type Settings = { visibility: "public" | "employers_only" | "private"; showContactToRecruiters: boolean; openToWork: boolean };

const OPTIONS = [
  { value: "public", title: "Public", text: "Any employer, recruiter or consultant on Talentra can find you in search." },
  { value: "employers_only", title: "Employers only", text: "Companies hiring directly and their recruiters can find you. Consultancies can't." },
  { value: "private", title: "Private", text: "Hidden from search. Only employers you apply to can see your profile." },
] as const;

export function PrivacySettings({ initial }: { initial: Settings }) {
  const [s, setS] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(s) !== JSON.stringify(saved);

  async function save() {
    setSaving(true);
    try {
      await api("/api/me/privacy", { method: "PATCH", body: s });
      toast.success("Privacy settings saved");
      setSaved(s);
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card className="h-fit">
      <CardHeader title="Profile visibility" />
      <CardBody className="space-y-4">
        <fieldset className="space-y-2">
          <legend className="sr-only">Who can find your profile</legend>
          {OPTIONS.map((o) => (
            <label key={o.value} className={cn("flex cursor-pointer items-start gap-3 rounded-md border p-3 transition-colors", s.visibility === o.value ? "border-brand-500 bg-brand-50/50" : "border-line hover:border-ink-300")}>
              <input type="radio" name="visibility" value={o.value} checked={s.visibility === o.value} onChange={() => setS({ ...s, visibility: o.value })} className="mt-1 accent-brand-600" />
              <span>
                <span className="block text-sm font-medium">{o.title}</span>
                <span className="block text-[13px] text-fg-muted">{o.text}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox className="mt-0.5" checked={s.showContactToRecruiters} onChange={(e) => setS({ ...s, showContactToRecruiters: e.target.checked })} />
          <span>Allow recruiters to contact me <span className="block text-[13px] text-fg-muted">Otherwise only employers you applied to can reach you.</span></span>
        </label>
        <label className="flex items-start gap-2.5 text-sm">
          <Checkbox className="mt-0.5" checked={s.openToWork} onChange={(e) => setS({ ...s, openToWork: e.target.checked })} />
          <span>Open to new opportunities</span>
        </label>
        <div className="flex justify-end">
          <Button onClick={save} loading={saving} disabled={!dirty}>Save changes</Button>
        </div>
      </CardBody>
    </Card>
  );
}
