"use client";

import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { CircleAlert, Play, RefreshCw } from "lucide-react";
import { Badge, Card, CardBody, CardHeader, EmptyState } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { api, ApiClientError } from "@/lib/api/client";

type RunStatus = "running" | "succeeded" | "succeeded_with_issues" | "failed";
type Execution = {
  id: string; pipeline: string | null; status: RunStatus; trigger: string; fullRefresh: boolean;
  rowsExtracted: number; rowsLoaded: number; rowsRejected: number; rowsFlagged: number; rowsRemoved: number;
  error: string | null; startedAt: string; finishedAt: string | null; durationMs: number | null;
};
type Pipeline = {
  code: string; name: string; description: string; target: string; enabled: boolean; scheduleSeconds: number;
  targetRows: number; watermark: string | null; lastRun: Execution | null; lastSuccessAt: string | null; stale: boolean;
  openIssues: { error: number; warning: number };
};
type Issue = {
  id: string; pipeline: string; rule: string; severity: "error" | "warning"; entityType: string; entityId: string;
  message: string; status: "open" | "resolved" | "ignored"; resolution: string | null; createdAt: string;
};

const STATUS: Record<RunStatus, { label: string; tone: "info" | "success" | "warning" | "danger" }> = {
  running: { label: "Running", tone: "info" },
  succeeded: { label: "Succeeded", tone: "success" },
  succeeded_with_issues: { label: "With issues", tone: "warning" },
  failed: { label: "Failed", tone: "danger" },
};

const ago = (iso: string | null) => (iso ? `${formatDistanceToNowStrict(new Date(iso))} ago` : "Never");
const n = (v: number) => v.toLocaleString("en-IN");

export function PipelinesWorkspace() {
  const [pipelines, setPipelines] = useState<Pipeline[] | null>(null);
  const [runs, setRuns] = useState<Execution[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [watchUntil, setWatchUntil] = useState(0);

  const refresh = useCallback(async () => {
    try {
      const [o, r] = await Promise.all([
        api<{ pipelines: Pipeline[] }>("/api/v1/pipelines"),
        api<Execution[]>("/api/v1/pipelines/executions?limit=25"),
      ]);
      setPipelines(o.pipelines);
      setRuns(r);
      setError(null);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not load the pipelines.");
    }
  }, []);

  useEffect(() => {
    api<{ pipelines: Pipeline[] }>("/api/v1/pipelines").then((o) => setPipelines(o.pipelines)).catch((e) =>
      setError(e instanceof ApiClientError ? e.message : "Could not load the pipelines."));
    api<Execution[]>("/api/v1/pipelines/executions?limit=25").then(setRuns).catch(() => undefined);
  }, []);

  // After queueing a run, follow it for two minutes; the worker records every run.
  useEffect(() => {
    if (!watchUntil) return;
    const t = setInterval(() => {
      if (Date.now() > watchUntil) setWatchUntil(0);
      else void refresh();
    }, 3000);
    return () => clearInterval(t);
  }, [watchUntil, refresh]);

  async function run(codes: string[] | null, fullRefresh: boolean, key: string) {
    setBusy(key);
    setNotice(null);
    try {
      const out = await api<{ queued: string[] }>("/api/v1/pipelines/runs", { method: "POST", body: { pipelines: codes, fullRefresh } });
      setNotice(`Queued ${out.queued.length === 1 ? "1 pipeline" : `${out.queued.length} pipelines`}${fullRefresh ? " (full refresh)" : ""}. Results appear below as each one finishes.`);
      setWatchUntil(Date.now() + 120_000);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not queue the run.");
    } finally {
      setBusy(null);
    }
  }

  const totals = pipelines?.reduce(
    (a, p) => ({ stale: a.stale + (p.stale ? 1 : 0), failed: a.failed + (p.lastRun?.status === "failed" ? 1 : 0),
      errors: a.errors + p.openIssues.error, warnings: a.warnings + p.openIssues.warning }),
    { stale: 0, failed: 0, errors: 0, warnings: 0 },
  );

  return (
    <div className="space-y-6">
      {error && (
        <div role="alert" className="flex items-start gap-2 rounded-md border border-danger-200 bg-danger-50 p-3 text-sm text-danger-700">
          <CircleAlert className="mt-0.5 size-4 shrink-0" aria-hidden /> {error}
        </div>
      )}
      {notice && <div role="status" className="rounded-md border border-info-200 bg-info-50 p-3 text-sm text-info-600">{notice}</div>}

      {totals && (
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Summary label="Pipelines" value={n(pipelines!.length)} hint={totals.stale ? `${totals.stale} not fresh` : "All fresh"} warn={totals.stale > 0} />
          <Summary label="Last run failed" value={n(totals.failed)} hint="Pipelines whose latest run failed" warn={totals.failed > 0} />
          <Summary label="Rejected records" value={n(totals.errors)} hint="Open errors: not loaded" warn={totals.errors > 0} />
          <Summary label="Flagged records" value={n(totals.warnings)} hint="Open warnings: loaded" warn={false} />
        </div>
      )}

      <Card>
        <CardHeader
          title="Pipelines"
          description="Each runs on its interval, reading only rows changed since its watermark; a full refresh runs once a day."
          action={
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => void refresh()} aria-label="Refresh"><RefreshCw className="size-3.5" aria-hidden /></Button>
              <Button variant="secondary" size="sm" loading={busy === "full"} onClick={() => void run(null, true, "full")}>Full refresh</Button>
              <Button size="sm" loading={busy === "all"} onClick={() => void run(null, false, "all")}><Play className="size-3.5" aria-hidden /> Run all</Button>
            </div>
          }
        />
        {pipelines === null ? (
          <CardBody><p className="text-sm text-fg-muted">Loading…</p></CardBody>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR><TH>Pipeline</TH><TH>Warehouse table</TH><TH className="text-right">Rows</TH><TH>Last run</TH><TH>Last success</TH><TH>Open issues</TH><TH /></TR>
              </THead>
              <tbody>
                {pipelines.map((p) => (
                  <TR key={p.code}>
                    <TD>
                      <div className="font-medium text-fg">{p.name}</div>
                      <div className="text-xs text-fg-muted">{p.description}</div>
                    </TD>
                    <TD><code className="text-xs">{p.target}</code></TD>
                    <TD className="text-right tabular-nums">{n(p.targetRows)}</TD>
                    <TD>
                      {p.lastRun ? (
                        <div className="space-y-0.5">
                          <Badge tone={STATUS[p.lastRun.status].tone}>{STATUS[p.lastRun.status].label}</Badge>
                          <div className="text-xs text-fg-muted">
                            {ago(p.lastRun.startedAt)} · {p.lastRun.trigger}{p.lastRun.fullRefresh ? ", full" : ""}
                          </div>
                        </div>
                      ) : <span className="text-xs text-fg-muted">Never run</span>}
                    </TD>
                    <TD>
                      <div className="text-sm">{ago(p.lastSuccessAt)}</div>
                      {p.stale && <Badge tone="warning">Not fresh</Badge>}
                    </TD>
                    <TD>
                      <div className="flex flex-wrap gap-1">
                        {p.openIssues.error > 0 && <Badge tone="danger">{p.openIssues.error} rejected</Badge>}
                        {p.openIssues.warning > 0 && <Badge tone="warning">{p.openIssues.warning} flagged</Badge>}
                        {!p.openIssues.error && !p.openIssues.warning && <span className="text-xs text-fg-muted">None</span>}
                      </div>
                    </TD>
                    <TD>
                      <Button variant="ghost" size="sm" loading={busy === p.code} onClick={() => void run([p.code], false, p.code)}>Run</Button>
                    </TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>

      <IssuesPanel key={runs[0]?.id ?? "none"} />

      <Card>
        <CardHeader title="Recent runs" description="Every run is recorded, including failures, with what it read, loaded, rejected, flagged and removed." />
        {runs.length === 0 ? (
          <CardBody><EmptyState title="No runs yet" description="Runs appear here once the schedule or an administrator starts one." /></CardBody>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <THead>
                <TR><TH>Pipeline</TH><TH>Status</TH><TH>Started</TH><TH className="text-right">Read</TH><TH className="text-right">Loaded</TH>
                  <TH className="text-right">Rejected</TH><TH className="text-right">Flagged</TH><TH className="text-right">Removed</TH><TH className="text-right">Time</TH></TR>
              </THead>
              <tbody>
                {runs.map((r) => (
                  <TR key={r.id}>
                    <TD className="font-medium">{pipelines?.find((p) => p.code === r.pipeline)?.name ?? r.pipeline}</TD>
                    <TD>
                      <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                      {r.error && <div className="mt-0.5 text-xs text-danger-700">{r.error}</div>}
                    </TD>
                    <TD className="text-xs text-fg-muted">{ago(r.startedAt)} · {r.trigger}{r.fullRefresh ? ", full" : ""}</TD>
                    <TD className="text-right tabular-nums">{n(r.rowsExtracted)}</TD>
                    <TD className="text-right tabular-nums">{n(r.rowsLoaded)}</TD>
                    <TD className="text-right tabular-nums">{n(r.rowsRejected)}</TD>
                    <TD className="text-right tabular-nums">{n(r.rowsFlagged)}</TD>
                    <TD className="text-right tabular-nums">{n(r.rowsRemoved)}</TD>
                    <TD className="text-right tabular-nums text-xs">{r.durationMs === null ? "—" : `${n(r.durationMs)} ms`}</TD>
                  </TR>
                ))}
              </tbody>
            </Table>
          </div>
        )}
      </Card>
    </div>
  );
}

function Summary({ label, value, hint, warn }: { label: string; value: string; hint: string; warn: boolean }) {
  return (
    <Card>
      <CardBody className="space-y-1">
        <div className="text-xs font-medium text-fg-muted">{label}</div>
        <div className={warn ? "text-2xl font-semibold text-warning-700" : "text-2xl font-semibold text-fg"}>{value}</div>
        <div className="text-xs text-fg-muted">{hint}</div>
      </CardBody>
    </Card>
  );
}

function IssuesPanel() {
  const [status, setStatus] = useState<"open" | "resolved" | "ignored">("open");
  const [severity, setSeverity] = useState<"" | "error" | "warning">("");
  const [issues, setIssues] = useState<Issue[] | null>(null);
  const [reviewing, setReviewing] = useState<{ id: string; status: "resolved" | "ignored" } | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const query = `/api/v1/pipelines/issues?status=${status}${severity ? `&severity=${severity}` : ""}&limit=200`;
  useEffect(() => {
    api<Issue[]>(query).then(setIssues).catch((e) => setError(e instanceof ApiClientError ? e.message : "Could not load issues."));
  }, [query]);

  async function save() {
    if (!reviewing) return;
    setSaving(true);
    setError(null);
    try {
      await api(`/api/v1/pipelines/issues/${reviewing.id}/review`, { method: "POST", body: { status: reviewing.status, note } });
      setReviewing(null);
      setNote("");
      setIssues(await api<Issue[]>(query));
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "Could not save the review.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader
        title="Data quality"
        description="Rejected records (errors) are kept out of the warehouse until they pass; flagged records (warnings) are loaded. Fix the source record and the next run resolves the issue."
        action={
          <div className="flex gap-2">
            <Select aria-label="Status" value={status} onChange={(e) => setStatus(e.target.value as typeof status)}>
              <option value="open">Open</option><option value="resolved">Resolved</option><option value="ignored">Ignored</option>
            </Select>
            <Select aria-label="Severity" value={severity} onChange={(e) => setSeverity(e.target.value as typeof severity)}>
              <option value="">All severities</option><option value="error">Rejected</option><option value="warning">Flagged</option>
            </Select>
          </div>
        }
      />
      {error && <CardBody><p role="alert" className="text-sm text-danger-700">{error}</p></CardBody>}
      {issues === null ? (
        <CardBody><p className="text-sm text-fg-muted">Loading…</p></CardBody>
      ) : issues.length === 0 ? (
        <CardBody><EmptyState title={status === "open" ? "No open issues" : `No ${status} issues`} description={status === "open" ? "Every record checked by the latest runs passed its rules." : undefined} /></CardBody>
      ) : (
        <div className="overflow-x-auto">
          <Table>
            <THead><TR><TH>Severity</TH><TH>Pipeline</TH><TH>Rule</TH><TH>Record</TH><TH>Found</TH><TH /></TR></THead>
            <tbody>
              {issues.map((i) => (
                <TR key={i.id}>
                  <TD><Badge tone={i.severity === "error" ? "danger" : "warning"}>{i.severity === "error" ? "Rejected" : "Flagged"}</Badge></TD>
                  <TD className="text-xs">{i.pipeline}</TD>
                  <TD>
                    <div className="text-sm">{i.message}</div>
                    <code className="text-2xs text-fg-muted">{i.rule}</code>
                    {i.resolution && <div className="mt-0.5 text-xs text-fg-muted">Review: {i.resolution}</div>}
                  </TD>
                  <TD><code className="text-2xs">{i.entityType} {i.entityId.slice(0, 8)}…</code></TD>
                  <TD className="text-xs text-fg-muted">{ago(i.createdAt)}</TD>
                  <TD>
                    {i.status === "open" && (reviewing?.id === i.id ? (
                      <div className="flex min-w-64 items-end gap-2">
                        <Field label={reviewing.status === "resolved" ? "What was fixed" : "Why it is accepted"} htmlFor={`note-${i.id}`} className="flex-1">
                          <Input id={`note-${i.id}`} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} />
                        </Field>
                        <Button size="sm" loading={saving} disabled={note.trim().length < 3} onClick={() => void save()}>Save</Button>
                        <Button size="sm" variant="ghost" onClick={() => setReviewing(null)}>Cancel</Button>
                      </div>
                    ) : (
                      <div className="flex gap-1">
                        <Button size="sm" variant="ghost" onClick={() => { setReviewing({ id: i.id, status: "resolved" }); setNote(""); }}>Resolve</Button>
                        <Button size="sm" variant="ghost" onClick={() => { setReviewing({ id: i.id, status: "ignored" }); setNote(""); }}>Ignore</Button>
                      </div>
                    ))}
                  </TD>
                </TR>
              ))}
            </tbody>
          </Table>
        </div>
      )}
    </Card>
  );
}
