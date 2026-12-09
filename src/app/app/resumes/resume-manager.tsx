"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { AlertTriangle, CheckCircle2, FileText, Loader2, RefreshCw, Trash2, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Label } from "@/components/ui/form-controls";
import { ConfirmDialog } from "@/components/ui/overlay";
import { Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from "@/components/ui/surface";
import { api, ApiClientError } from "@/lib/api/client";

type Skill = { skillId: string; name: string; mentions: number; sections: string[]; onProfile?: boolean };
type Processing = {
  documentId?: string;
  status: "pending" | "processing" | "ready" | "failed" | "not_processed";
  errorCode?: string | null;
  message?: string | null;
  pages?: number | null;
  chunks?: number;
  sections?: string[];
  skills?: Skill[];
  injectionWarnings?: number;
  processedAt?: string | null;
};
type Resume = {
  id: string; label: string; version: number; fileName: string; sizeBytes: number; isPrimary: boolean;
  uploadedAt: string; processing: Processing;
};
type Detail = Resume & { passages?: { section: string; text: string; page: number | null }[] };

const MAX_BYTES = 5 * 1024 * 1024;
const BASE = "/api/v1/documents/resumes";
const SECTION_LABEL: Record<string, string> = {
  header: "Header", summary: "Summary", experience: "Experience", education: "Education", skills: "Skills",
  projects: "Projects", certifications: "Certifications", achievements: "Achievements", languages: "Languages",
  publications: "Publications", interests: "Interests", other: "Other",
};

function StatusBadge({ p }: { p: Processing }) {
  switch (p.status) {
    case "ready": return <Badge tone="success"><CheckCircle2 className="size-3" />Read</Badge>;
    case "failed": return <Badge tone="danger"><AlertTriangle className="size-3" />Could not read</Badge>;
    case "not_processed": return <Badge tone="neutral">Not read yet</Badge>;
    default: return <Badge tone="info"><Loader2 className="size-3 animate-spin" />Reading</Badge>;
  }
}

function kb(bytes: number) {
  return bytes >= 1024 * 1024 ? `${(bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function ResumeManager() {
  const [resumes, setResumes] = useState<Resume[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [label, setLabel] = useState("");
  const [makePrimary, setMakePrimary] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [fileError, setFileError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [detail, setDetail] = useState<Record<string, Detail>>({});
  const [removing, setRemoving] = useState<Resume | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  // Bumping `tick` reloads the list; effects only fetch, and state is set when the response arrives.
  const [tick, setTick] = useState(0);
  const load = useCallback(() => setTick((t) => t + 1), []);

  useEffect(() => {
    const ctrl = new AbortController();
    fetch(BASE, { signal: ctrl.signal, credentials: "same-origin" })
      .then(async (res) => {
        const json = await res.json().catch(() => null);
        if (!res.ok) throw new Error(json?.error?.message ?? "Could not load your resumes");
        return json.data as Resume[];
      })
      .then((data) => { setResumes(data); setLoadError(null); })
      .catch((e: Error) => { if (!ctrl.signal.aborted) setLoadError(e.message || "Could not load your resumes"); });
    return () => ctrl.abort();
  }, [tick]);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const d = await api<Detail>(`${BASE}/${id}`);
      setDetail((prev) => ({ ...prev, [id]: d }));
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not load the resume details");
    }
  }, []);

  // While anything is being read, check again every few seconds.
  const inFlight = resumes?.some((r) => r.processing.status === "pending" || r.processing.status === "processing");
  useEffect(() => {
    if (!inFlight) return;
    const t = setInterval(load, 3000);
    return () => clearInterval(t);
  }, [inFlight, load]);

  // Keep an open panel current once its resume finishes processing.
  const openStatus = resumes?.find((r) => r.id === open)?.processing.status;
  useEffect(() => {
    if (!open || !openStatus || openStatus === "pending" || openStatus === "processing") return;
    const ctrl = new AbortController();
    fetch(`${BASE}/${open}`, { signal: ctrl.signal, credentials: "same-origin" })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => { if (json) setDetail((prev) => ({ ...prev, [open]: json.data as Detail })); })
      .catch(() => { /* aborted or offline: the panel keeps its last state */ });
    return () => ctrl.abort();
  }, [open, openStatus]);

  function pick(f: File | null) {
    setFileError(null);
    if (f && f.size > MAX_BYTES) { setFileError("The file is larger than 5 MB"); setFile(null); return; }
    setFile(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file) { setFileError("Choose a PDF or Word file"); return; }
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      if (label.trim()) form.append("label", label.trim());
      form.append("makePrimary", String(makePrimary));
      const res = await fetch(BASE, { method: "POST", body: form, credentials: "same-origin" });
      const json = await res.json().catch(() => null);
      if (!res.ok) {
        const err = json?.error;
        if (err?.code === "CONFLICT") setFileError("You have already uploaded this file.");
        else setFileError(err?.message ?? "Upload failed");
        return;
      }
      const uploaded = json.data as Resume & { processing: Processing & { queued?: boolean } };
      toast.success(uploaded.processing.queued === false
        ? "Uploaded. Reading is delayed; it will start shortly."
        : "Uploaded. We are reading your resume now.");
      setFile(null); setLabel(""); setMakePrimary(true);
      if (inputRef.current) inputRef.current.value = "";
      setOpen(uploaded.id);
      load();
    } catch {
      setFileError("Upload failed. Check your connection and try again.");
    } finally { setUploading(false); }
  }

  async function reprocess(r: Resume) {
    setBusy(r.id);
    try {
      await api(`${BASE}/${r.id}/reprocess`, { method: "POST" });
      toast.success("Reading your resume again");
      load();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not start reading");
    } finally { setBusy(null); }
  }

  async function addSkills(r: Resume, skills: Skill[]) {
    setBusy(r.id);
    try {
      const out = await api<{ added: string[] }>(`${BASE}/${r.id}/apply-skills`, { method: "POST", body: { skillIds: skills.map((s) => s.skillId) } });
      toast.success(out.added.length === 1 ? "Added 1 skill to your profile" : `Added ${out.added.length} skills to your profile`);
      await loadDetail(r.id);
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not update your profile");
    } finally { setBusy(null); }
  }

  async function remove() {
    if (!removing) return;
    setBusy(removing.id);
    try {
      await api(`${BASE}/${removing.id}`, { method: "DELETE" });
      toast.success("Resume removed");
      setRemoving(null);
      load();
    } catch (e) {
      toast.error(e instanceof ApiClientError ? e.message : "Could not remove the resume");
    } finally { setBusy(null); }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
      <div className="space-y-4">
        {loadError && (
          <Card><CardBody className="flex items-center justify-between gap-3 text-sm text-danger-700">
            {loadError}<Button variant="secondary" size="sm" onClick={() => void load()}>Try again</Button>
          </CardBody></Card>
        )}
        {resumes === null && !loadError && [0, 1].map((i) => <Skeleton key={i} className="h-28" />)}
        {resumes?.length === 0 && (
          <Card><EmptyState icon={<FileText />} title="No resumes yet" description="Upload your resume to let us find your sections and skills." /></Card>
        )}
        {resumes?.map((r) => {
          const p = r.processing;
          const d = detail[r.id];
          const skills = d?.processing.skills ?? p.skills ?? [];
          const missing = skills.filter((s) => s.onProfile === false);
          const isOpen = open === r.id;
          return (
            <Card key={r.id}>
              <CardHeader
                title={<span className="flex flex-wrap items-center gap-2">{r.label}<span className="text-xs font-normal text-fg-muted">v{r.version}</span>
                  {r.isPrimary && <Badge tone="brand">Primary</Badge>}<StatusBadge p={p} /></span>}
                description={`${r.fileName} · ${kb(r.sizeBytes)} · uploaded ${format(new Date(r.uploadedAt), "d MMM yyyy")}`}
                action={
                  <div className="flex gap-1">
                    {(p.status === "failed" || p.status === "not_processed") && (
                      <Button variant="secondary" size="sm" loading={busy === r.id} onClick={() => void reprocess(r)}>
                        <RefreshCw className="size-3.5" />Read again
                      </Button>
                    )}
                    <Button variant="ghost" size="sm" aria-label={`Remove ${r.label}`} onClick={() => setRemoving(r)}>
                      <Trash2 className="size-3.5" />
                    </Button>
                  </div>
                }
              />
              <CardBody className="space-y-3 text-sm">
                {(p.status === "pending" || p.status === "processing") && (
                  <p className="text-fg-muted">Reading your resume. This usually takes a few seconds.</p>
                )}
                {p.status === "failed" && <p className="text-danger-700">{p.message}</p>}
                {p.status === "not_processed" && <p className="text-fg-muted">{p.message}</p>}
                {p.status === "ready" && (
                  <>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-fg-muted">Sections found:</span>
                      {(p.sections ?? []).filter((s) => s !== "header").map((s) => <Badge key={s}>{SECTION_LABEL[s] ?? s}</Badge>)}
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-fg-muted">Skills found:</span>
                      {skills.length === 0 && <span className="text-fg-muted">none from our skills list</span>}
                      {skills.map((s) => (
                        <Badge key={s.skillId} tone={s.onProfile ? "success" : "neutral"} title={s.onProfile ? "Already on your profile" : undefined}>
                          {s.name}
                        </Badge>
                      ))}
                    </div>
                    {(p.injectionWarnings ?? 0) > 0 && (
                      <p className="flex items-start gap-2 rounded-sm bg-warning-50 p-2 text-warning-700">
                        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                        Part of this resume reads like instructions to an automated system. Hiring teams will see it marked, and it is never followed.
                      </p>
                    )}
                    <div className="flex flex-wrap gap-2">
                      <Button variant="secondary" size="sm" onClick={() => {
                        const next = isOpen ? null : r.id;
                        setOpen(next);
                        if (next && !d) void loadDetail(r.id);
                      }}>
                        {isOpen ? "Hide what we read" : "Show what we read"}
                      </Button>
                      {missing.length > 0 && (
                        <Button variant="accent" size="sm" loading={busy === r.id} onClick={() => void addSkills(r, missing)}>
                          Add {missing.length} {missing.length === 1 ? "skill" : "skills"} to my profile
                        </Button>
                      )}
                    </div>
                    {isOpen && !d && <Skeleton className="h-24" />}
                    {isOpen && d?.passages && (
                      <div className="space-y-3 border-t border-line pt-3">
                        <p className="text-xs text-fg-muted">Email addresses and phone numbers are masked before your resume is stored for search.</p>
                        {d.passages.map((x, i) => (
                          <div key={i}>
                            <p className="text-2xs font-semibold uppercase tracking-wide text-fg-muted">
                              {SECTION_LABEL[x.section] ?? x.section}{x.page ? ` · page ${x.page}` : ""}
                            </p>
                            <p className="whitespace-pre-line">{x.text}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </>
                )}
              </CardBody>
            </Card>
          );
        })}
      </div>

      <Card className="h-fit">
        <CardHeader title="Upload a resume" description="PDF or Word (.docx), up to 5 MB." />
        <CardBody>
          <form onSubmit={submit} className="space-y-4">
            <Field label="File" htmlFor="resume-file" error={fileError ?? undefined} required>
              <Input
                id="resume-file" ref={inputRef} type="file"
                accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                onChange={(e) => pick(e.target.files?.[0] ?? null)}
              />
            </Field>
            <Field label="Name" htmlFor="resume-label" hint="For example: Backend roles">
              <Input id="resume-label" maxLength={120} value={label} onChange={(e) => setLabel(e.target.value)} />
            </Field>
            <div className="flex items-center gap-2">
              <Checkbox id="resume-primary" checked={makePrimary} onChange={(e) => setMakePrimary(e.target.checked)} />
              <Label htmlFor="resume-primary">Use as my primary resume</Label>
            </div>
            <Button type="submit" className="w-full" loading={uploading}><Upload className="size-4" />Upload</Button>
            <p className="text-xs text-fg-muted">
              Your resume is processed on our servers and is not sent to outside AI services. Removing a resume deletes what we read from it.
            </p>
          </form>
        </CardBody>
      </Card>

      <ConfirmDialog
        open={removing !== null}
        onOpenChange={(o) => { if (!o) setRemoving(null); }}
        title="Remove this resume?"
        description="What we read from it is deleted. Applications you already sent with it keep their copy."
        confirmLabel="Remove"
        tone="danger"
        loading={busy === removing?.id}
        onConfirm={() => void remove()}
      />
    </div>
  );
}
