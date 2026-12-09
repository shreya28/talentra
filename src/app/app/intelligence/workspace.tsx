"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, CircleAlert, CircleDashed, Loader2, ShieldCheck, Sparkles, XCircle } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { api, ApiClientError } from "@/lib/api/client";
import { cn } from "@/lib/utils";

type Option = { id: string; label: string };
type Agent = { name: string; label: string; description: string; approval: boolean };
type Status = "queued" | "running" | "awaiting_approval" | "succeeded" | "failed" | "refused" | "cancelled";
type StepRow = { seq: number; node: string; status: "succeeded" | "failed" | "skipped"; summary: string; durationMs: number };
type Section =
  | { kind: "metrics"; title?: string; items: { label: string; value: string | number }[] }
  | { kind: "table"; title?: string; columns: string[]; rows: (string | number)[][] }
  | { kind: "list"; title?: string; items: string[] }
  | { kind: "text"; title?: string; body: string };
type Report = { title: string; summary: string; sections: Section[]; generatedBy: "data" | "model" | "template"; notes: string[] };
type Approval = {
  id: string; executionId: string; kind: "shortlist" | "outreach" | "interview_preparation"; status: string; summary: string;
  payload: Record<string, unknown>; result: Record<string, unknown> | null; expiresAt: string;
};
type Run = {
  id: string; agent: string; label: string; status: Status; request: string | null; routedBy: string | null;
  errorMessage: string | null; stepCount: number; createdAt: string; output?: Report | null; steps?: StepRow[]; approvals?: Approval[];
};

const STATUS: Record<Status, { label: string; tone: "neutral" | "brand" | "success" | "warning" | "danger" | "info" }> = {
  queued: { label: "Queued", tone: "neutral" },
  running: { label: "Running", tone: "info" },
  awaiting_approval: { label: "Needs your approval", tone: "warning" },
  succeeded: { label: "Done", tone: "success" },
  failed: { label: "Failed", tone: "danger" },
  refused: { label: "Not allowed", tone: "danger" },
  cancelled: { label: "Cancelled", tone: "neutral" },
};
const BY: Record<Report["generatedBy"], string> = { data: "From your data", model: "Written with an AI model", template: "Template wording" };
const FINAL: Status[] = ["succeeded", "failed", "refused", "cancelled", "awaiting_approval"];

export function IntelligenceWorkspace({ jobs, applications }: { jobs: Option[]; applications: Option[] }) {
  const [agents, setAgents] = useState<Agent[] | null>(null);
  const [model, setModel] = useState<string>("not_connected");
  const [selected, setSelected] = useState<string | null>(null);
  const [history, setHistory] = useState<Run[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const refreshHistory = useCallback(async () => {
    setHistory(await api<Run[]>("/api/v1/agents/executions?limit=15"));
  }, []);

  useEffect(() => {
    api<{ agents: Agent[]; languageModel: string }>("/api/v1/agents")
      .then((d) => { setAgents(d.agents); setModel(d.languageModel); setSelected(d.agents[0]?.name ?? null); })
      .catch((e) => setLoadError(e instanceof ApiClientError ? e.message : "Agents are unavailable right now."));
    api<Run[]>("/api/v1/agents/executions?limit=15").then(setHistory).catch(() => undefined);
  }, []);

  if (loadError) return <Card><EmptyState icon={<CircleAlert />} title="Agents are unavailable" description={loadError} /></Card>;
  if (!agents) return <Card><CardBody><Loader2 className="size-5 animate-spin text-fg-subtle" aria-label="Loading" /></CardBody></Card>;
  if (agents.length === 0) return <Card><EmptyState icon={<Sparkles />} title="No agents for your role" description="Agents appear here when your role can use them." /></Card>;

  const agent = agents.find((a) => a.name === selected) ?? agents[0]!;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <div className="space-y-6">
        <Card>
          <CardHeader title="Agents" description={model === "connected" ? "An AI model is connected for wording; decisions stay with you." : "No AI model is connected. Agents still work from your data and label any template wording."} />
          <CardBody className="pt-0">
            <ul className="space-y-1.5" role="listbox" aria-label="Agents">
              {agents.map((a) => (
                <li key={a.name}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={a.name === agent.name}
                    onClick={() => setSelected(a.name)}
                    className={cn("w-full rounded-md border px-3 py-2.5 text-left transition-colors",
                      a.name === agent.name ? "border-brand-300 bg-brand-50" : "border-line hover:bg-ink-50")}
                  >
                    <span className="flex items-center justify-between gap-2 text-[13px] font-medium">
                      {a.label}
                      {a.approval && <Badge tone="neutral" title="Changes need your approval"><ShieldCheck className="size-3" aria-hidden /> Approval</Badge>}
                    </span>
                    <span className="mt-0.5 block text-xs text-fg-muted">{a.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          </CardBody>
        </Card>
        <RunForm key={agent.name} agent={agent} jobs={jobs} applications={applications}
                 onStarted={(id) => { setActiveId(id); refreshHistory().catch(() => undefined); }} />
        <History runs={history} activeId={activeId} onOpen={setActiveId} />
      </div>
      <div>
        {activeId ? (
          <RunView key={activeId} id={activeId} onChanged={() => refreshHistory().catch(() => undefined)} />
        ) : (
          <Card><EmptyState icon={<Sparkles />} title="Run an agent" description="Choose an agent, fill in what it needs and start it. Its steps appear here live." /></Card>
        )}
      </div>
    </div>
  );
}

function RunForm({ agent, jobs, applications, onStarted }: { agent: Agent; jobs: Option[]; applications: Option[]; onStarted: (id: string) => void }) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [request, setRequest] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  const needsJob = agent.name === "recruitment" || agent.name === "sourcing";
  const needsApp = agent.name === "interview";
  const missing = (needsJob && !values.jobId) || (needsApp && !values.applicationId);

  async function start(useRouting: boolean) {
    setBusy(true);
    setError(null);
    const input: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(values)) if (v !== "") input[k] = /^\d+$/.test(v) ? Number(v) : v;
    try {
      const run = await api<Run>("/api/v1/agents/executions", {
        method: "POST",
        body: useRouting ? { request, input } : { agent: agent.name, request: request || null, input },
      });
      if (run.status === "refused") setError(run.errorMessage ?? "Your role cannot use this agent.");
      onStarted(run.id);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "The run could not be started.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card>
      <CardHeader title={agent.label} description="What the agent needs" />
      <CardBody className="space-y-4 pt-0">
        {needsJob && (
          <Field label="Job" htmlFor="agent-job" required>
            {jobs.length ? (
              <Select id="agent-job" value={values.jobId ?? ""} onChange={set("jobId")}>
                <option value="">Choose a published job…</option>
                {jobs.map((j) => <option key={j.id} value={j.id}>{j.label}</option>)}
              </Select>
            ) : <p className="text-xs text-fg-muted">You have no published jobs to work on.</p>}
          </Field>
        )}
        {agent.name === "recruitment" && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="Shortlist up to" htmlFor="agent-size"><Input id="agent-size" type="number" min={1} max={20} placeholder="5" value={values.shortlistSize ?? ""} onChange={set("shortlistSize")} /></Field>
            <Field label="Minimum match" htmlFor="agent-min"><Input id="agent-min" type="number" min={0} max={100} placeholder="60" value={values.minScore ?? ""} onChange={set("minScore")} /></Field>
          </div>
        )}
        {agent.name === "sourcing" && (
          <Field label="Candidates to find" htmlFor="agent-size"><Input id="agent-size" type="number" min={1} max={20} placeholder="10" value={values.size ?? ""} onChange={set("size")} /></Field>
        )}
        {needsApp && (
          <Field label="Application" htmlFor="agent-app" required hint="Shortlisted, interviewing or offered applications you work on.">
            {applications.length ? (
              <Select id="agent-app" value={values.applicationId ?? ""} onChange={set("applicationId")}>
                <option value="">Choose an application…</option>
                {applications.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
              </Select>
            ) : <p className="text-xs text-fg-muted">No applications are at interview stage.</p>}
          </Field>
        )}
        {agent.name === "career" && (
          <Field label="Jobs to show" htmlFor="agent-limit"><Input id="agent-limit" type="number" min={1} max={10} placeholder="5" value={values.limit ?? ""} onChange={set("limit")} /></Field>
        )}
        {agent.name === "workforce" && (
          <Field label="Period (days)" htmlFor="agent-days"><Input id="agent-days" type="number" min={7} max={365} placeholder="90" value={values.days ?? ""} onChange={set("days")} /></Field>
        )}
        <Field label="Or describe what you need" htmlFor="agent-request" hint="Talentra picks the agent. The details above are still used.">
          <Textarea id="agent-request" rows={2} maxLength={1000} value={request} onChange={(e) => setRequest(e.target.value)} placeholder="For example: who should I shortlist for this job?" />
        </Field>
        {error && <p role="alert" className="text-xs text-danger-700">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <Button onClick={() => start(false)} loading={busy} disabled={missing}><Sparkles aria-hidden /> Run {agent.label.toLowerCase()}</Button>
          <Button variant="secondary" onClick={() => start(true)} disabled={busy || !request.trim()}>Let Talentra choose</Button>
        </div>
      </CardBody>
    </Card>
  );
}

function History({ runs, activeId, onOpen }: { runs: Run[]; activeId: string | null; onOpen: (id: string) => void }) {
  if (!runs.length) return null;
  return (
    <Card>
      <CardHeader title="Recent runs" />
      <CardBody className="pt-0">
        <ul className="divide-y divide-line">
          {runs.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)} className={cn("flex w-full items-center justify-between gap-3 py-2 text-left", r.id === activeId && "font-medium")}>
                <span className="min-w-0">
                  <span className="block truncate text-[13px]">{r.label}</span>
                  <span className="block text-2xs text-fg-subtle">{new Date(r.createdAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
                </span>
                <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
              </button>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

function RunView({ id, onChanged }: { id: string; onChanged: () => void }) {
  const [run, setRun] = useState<Run | null>(null);
  const [steps, setSteps] = useState<StepRow[]>([]);
  const [status, setStatus] = useState<Status>("queued");
  const [live, setLive] = useState(false);
  const source = useRef<EventSource | null>(null);

  const apply = useCallback((r: Run) => {
    setRun(r);
    setSteps(r.steps ?? []);
    setStatus(r.status);
    return r;
  }, []);
  const load = useCallback(() => api<Run>(`/api/v1/agents/executions/${id}`).then(apply), [id, apply]);

  const follow = useCallback((after: number) => {
    source.current?.close();
    const es = new EventSource(`/api/v1/agents/executions/${id}/events?after=${after}`);
    source.current = es;
    setLive(true);
    es.addEventListener("step", (e) => {
      const s = JSON.parse((e as MessageEvent).data) as StepRow;
      setSteps((prev) => (prev.some((p) => p.seq === s.seq) ? prev : [...prev, s]));
    });
    es.addEventListener("status", (e) => setStatus(JSON.parse((e as MessageEvent).data).status));
    es.addEventListener("done", () => {
      es.close();
      setLive(false);
      load().then(onChanged).catch(() => undefined);
    });
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) setLive(false); };
  }, [id, load, onChanged]);

  useEffect(() => {
    api<Run>(`/api/v1/agents/executions/${id}`)
      .then((r) => { apply(r); if (!FINAL.includes(r.status)) follow(r.steps?.at(-1)?.seq ?? 0); })
      .catch(() => undefined);
    return () => source.current?.close();
  }, [id, apply, follow]);

  if (!run) return <Card><CardBody><Loader2 className="size-5 animate-spin text-fg-subtle" aria-label="Loading" /></CardBody></Card>;
  const pending = run.approvals?.find((a) => a.status === "pending" || a.status === "approved");

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader
          title={run.label}
          description={run.request ? `“${run.request}”${run.routedBy && run.routedBy !== "explicit" ? ` · agent chosen by ${run.routedBy === "model" ? "the AI model" : "keyword rules"}` : ""}` : undefined}
          action={<Badge tone={STATUS[status].tone}>{live && <Loader2 className="size-3 animate-spin" aria-hidden />}{STATUS[status].label}</Badge>}
        />
        <CardBody className="pt-0">
          <ol className="space-y-2" aria-live="polite" aria-label="Steps">
            {steps.map((s) => (
              <li key={s.seq} className="flex gap-2.5 text-[13px]">
                {s.status === "succeeded" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success-600" aria-label="Done" />
                  : s.status === "failed" ? <XCircle className="mt-0.5 size-4 shrink-0 text-danger-600" aria-label="Failed" />
                  : <CircleDashed className="mt-0.5 size-4 shrink-0 text-fg-subtle" aria-label="Skipped" />}
                <span className="min-w-0 flex-1">{s.summary}</span>
                <span className="text-2xs text-fg-subtle tabular">{s.durationMs < 1000 ? `${s.durationMs} ms` : `${(s.durationMs / 1000).toFixed(1)} s`}</span>
              </li>
            ))}
            {live && <li className="flex gap-2.5 text-[13px] text-fg-muted"><Loader2 className="mt-0.5 size-4 animate-spin" aria-hidden /> Working…</li>}
            {!live && !steps.length && <li className="text-[13px] text-fg-muted">No steps ran.</li>}
          </ol>
          {run.errorMessage && status !== "succeeded" && <p role="alert" className="mt-3 text-xs text-danger-700">{run.errorMessage}</p>}
        </CardBody>
      </Card>
      {pending && status === "awaiting_approval" && <ApprovalPanel approval={pending} onDone={() => { load().then(() => follow(steps.at(-1)?.seq ?? 0)).catch(() => undefined); }} />}
      {run.output && <ReportView report={run.output} />}
    </div>
  );
}

function ApprovalPanel({ approval, onDone }: { approval: Approval; onDone: () => void }) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<"approve" | "reject" | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A shortlist approved earlier whose moves were interrupted can be finished from here.
  async function performShortlist(apps: { applicationId: string; name: string }[]) {
    let i = 0;
    for (const a of apps) {
      i += 1;
      setProgress(`Moving ${i} of ${apps.length}: ${a.name}`);
      try {
        await api(`/api/applications/${a.applicationId}/status`, { method: "PATCH", body: { status: "shortlisted", note: "Approved from an AI shortlist proposal" } });
      } catch {
        // Not moved (stage changed or no access); the backend verifies and reports which ones moved.
      }
    }
    setProgress("Checking the result…");
    await api(`/api/v1/agents/approvals/${approval.id}/complete`, { method: "POST" });
  }

  async function decide(approve: boolean) {
    setBusy(approve ? "approve" : "reject");
    setError(null);
    try {
      if (approval.status === "approved") {
        await performShortlist(approval.payload.applications as { applicationId: string; name: string }[]);
      } else {
        const out = await api<{ status: string; payload: Record<string, unknown> | null }>(`/api/v1/agents/approvals/${approval.id}/decision`, {
          method: "POST", body: { decision: approve ? "approve" : "reject", note: note || null },
        });
        if (out.status === "approved" && out.payload) await performShortlist(out.payload.applications as { applicationId: string; name: string }[]);
      }
      onDone();
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "The decision could not be saved.");
    } finally {
      setBusy(null);
      setProgress(null);
    }
  }

  const p = approval.payload;
  return (
    <Card className="border-warning-600/30">
      <CardHeader title="Your approval is needed" description={approval.summary} />
      <CardBody className="space-y-4 pt-0">
        {approval.kind === "shortlist" && (
          <ul className="space-y-1 text-[13px]">
            {(p.applications as { applicationId: string; name: string; score: number }[]).map((a) => (
              <li key={a.applicationId} className="flex justify-between gap-2"><span>{a.name}</span><span className="tabular text-fg-muted">{a.score}% match</span></li>
            ))}
          </ul>
        )}
        {approval.kind === "outreach" && (
          <div className="rounded-md bg-ink-50 p-3 text-[13px]">
            <p className="font-medium">{String(p.subject)}</p>
            <p className="mt-1 whitespace-pre-line text-fg-muted">{String(p.body)}</p>
            <p className="mt-2 text-2xs text-fg-subtle">To {(p.candidates as string[]).length} candidates. Approving queues the outreach; delivery is not built yet, so nothing is sent.</p>
          </div>
        )}
        {approval.kind === "interview_preparation" && (
          <p className="text-[13px] text-fg-muted">Saves {(p.questions as string[]).length} questions to the scheduled interview so the panel can use them.</p>
        )}
        <p className="text-2xs text-fg-subtle">Expires {new Date(approval.expiresAt).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}. Your access is checked again when you approve.</p>
        {approval.status === "pending" && (
          <Field label="Note (optional)" htmlFor="approval-note"><Input id="approval-note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        )}
        {progress && <p className="text-xs text-fg-muted" aria-live="polite">{progress}</p>}
        {error && <p role="alert" className="text-xs text-danger-700">{error}</p>}
        <div className="flex gap-2">
          <Button onClick={() => decide(true)} loading={busy === "approve"} disabled={busy !== null}>{approval.status === "approved" ? "Finish shortlisting" : "Approve"}</Button>
          {approval.status === "pending" && <Button variant="secondary" onClick={() => decide(false)} loading={busy === "reject"} disabled={busy !== null}>Reject</Button>}
        </div>
      </CardBody>
    </Card>
  );
}

function ReportView({ report }: { report: Report }) {
  return (
    <Card>
      <CardHeader title={report.title} description={report.summary} action={<Badge tone={report.generatedBy === "model" ? "brand" : "neutral"}>{BY[report.generatedBy]}</Badge>} />
      <CardBody className="space-y-6 pt-0">
        {report.sections.map((s, i) => (
          <section key={i}>
            {s.title && <h3 className="mb-2 text-[13px] font-semibold">{s.title}</h3>}
            {s.kind === "metrics" && (
              <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {s.items.map((m) => (
                  <div key={m.label} className="rounded-md border border-line px-3 py-2">
                    <dt className="text-2xs text-fg-muted">{m.label}</dt>
                    <dd className="text-lg font-semibold tabular">{m.value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {s.kind === "table" && (s.rows.length ? (
              <div className="overflow-x-auto">
                <Table>
                  <THead><TR>{s.columns.map((c) => <TH key={c}>{c}</TH>)}</TR></THead>
                  <tbody>{s.rows.map((r, j) => <TR key={j}>{r.map((c, k) => <TD key={k} className={typeof c === "number" ? "tabular" : undefined}>{c}</TD>)}</TR>)}</tbody>
                </Table>
              </div>
            ) : <p className="text-[13px] text-fg-muted">Nothing to show.</p>)}
            {s.kind === "list" && <ul className="list-disc space-y-1 pl-5 text-[13px]">{s.items.map((it, j) => <li key={j}>{it}</li>)}</ul>}
            {s.kind === "text" && <p className="whitespace-pre-line text-[13px] text-fg-muted">{s.body}</p>}
          </section>
        ))}
        {report.notes.length > 0 && (
          <ul className="space-y-1 border-t border-line pt-3 text-2xs text-fg-subtle">{report.notes.map((n) => <li key={n}>{n}</li>)}</ul>
        )}
      </CardBody>
    </Card>
  );
}
