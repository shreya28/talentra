"use client";

import { useChartColors } from "@/lib/chart-colors";
import { useCallback, useEffect, useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { CircleAlert, Plug, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Badge, Card, CardBody, CardHeader, EmptyState, Skeleton } from "@/components/ui/surface";
import { Button } from "@/components/ui/button";
import { Checkbox, Field, Input, Select } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { api, ApiClientError } from "@/lib/api/client";

// ------------------------------------------------------------------------------------------- types
type Overview = {
  totals: { calls: number; succeeded: number; failed: number; blocked: number; blockedPersonalData: number; blockedBudget: number;
    fallbacks: number; inputTokens: number; outputTokens: number; costUsd: number | null; unpricedCalls: number; users: number;
    errorRate: number | null; chatLatencyMs: { p50: number | null; p95: number | null } };
  byProvider: { provider: string; operation: string; calls: number; failed: number; blocked: number; tokens: number; costUsd: number | null; p95LatencyMs: number | null }[];
  byPurpose: { purpose: string; calls: number; tokens: number; costUsd: number | null }[];
  connected: boolean; notes: string[];
};
type Day = { day: string; calls: number; failed: number; blocked: number; tokens: number; costUsd: number | null };
type Health = { state: "healthy" | "degraded" | "no_recent_traffic" | "not_configured"; windowMinutes: number; calls: number; failed: number;
  p95LatencyMs: number | null; lastSuccessAt: string | null;
  lastCheck: { ok: boolean; latencyMs: number | null; errorCode: string | null; trigger: string; checkedAt: string } | null };
type Provider = { provider: string; label: string; isEnabled: boolean; model: string | null; priority: number; supportsStructuredOutput: boolean;
  inputPricePerMtokUsd: number | null; outputPricePerMtokUsd: number | null; keyConfigured: boolean; environmentModel: string | null;
  routable: boolean; updatedAt: string; health: Health };
type Providers = { providers: Provider[]; environmentDefault: string | null; routing: string[]; personalDataToProviders: boolean; dailyTokenBudgetPerUser: number };
type Row = Record<string, string | number | null>;
type Request = { id: string; operation: string; provider: string; model: string; purpose: string; status: "success" | "error" | "blocked";
  errorCode: string | null; inputTokens: number; outputTokens: number; latencyMs: number; costUsd: number | null;
  containsPersonalData: boolean; requestId: string | null; executionId: string | null; fallbackFrom: string | null; createdAt: string };

// ---------------------------------------------------------------------------------------- helpers
const n = (v: number) => v.toLocaleString("en-IN");
const usd = (v: number | null) => (v == null ? "—" : `$${v < 0.01 && v > 0 ? v.toFixed(4) : v.toFixed(2)}`);
const ms = (v: number | null) => (v == null ? "—" : v >= 1000 ? `${(v / 1000).toFixed(1)} s` : `${Math.round(v)} ms`);
const ago = (iso: string | null) => (iso ? `${formatDistanceToNowStrict(new Date(iso))} ago` : "Never");
const msg = (e: unknown, f: string) => (e instanceof ApiClientError ? e.message : f);

const HEALTH: Record<Health["state"], { label: string; tone: "success" | "warning" | "neutral" | "danger" }> = {
  healthy: { label: "Healthy", tone: "success" },
  degraded: { label: "Degraded", tone: "danger" },
  no_recent_traffic: { label: "No recent traffic", tone: "neutral" },
  not_configured: { label: "No API key", tone: "warning" },
};
const STATUS: Record<Request["status"], "success" | "danger" | "warning"> = { success: "success", error: "danger", blocked: "warning" };

function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card><CardBody className="space-y-1">
      <p className="text-sm text-fg-muted">{label}</p>
      <p className="text-2xl font-semibold tabular-nums text-fg">{value}</p>
      {hint && <p className="text-xs text-fg-subtle">{hint}</p>}
    </CardBody></Card>
  );
}

// -------------------------------------------------------------------------------------- workspace
export function AiOperationsWorkspace({ canConfigure }: { canConfigure: boolean }) {
  const [days, setDays] = useState(30);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [series, setSeries] = useState<Day[]>([]);
  const [providers, setProviders] = useState<Providers | null>(null);
  const [costs, setCosts] = useState<Row[]>([]);
  const [latency, setLatency] = useState<Row[]>([]);
  const [errors, setErrors] = useState<Row[]>([]);
  const [error, setError] = useState<string | null>(null);

  const loadProviders = useCallback(() => api<Providers>("/api/v1/ai-operations/providers").then(setProviders), []);

  useEffect(() => {
    let live = true;
    Promise.all([
      api<Overview>(`/api/v1/ai-operations/overview?days=${days}`),
      api<{ series: Day[] }>(`/api/v1/ai-operations/usage?days=${days}`),
      api<{ rows: Row[] }>(`/api/v1/ai-operations/costs?days=${days}`),
      api<{ rows: Row[] }>(`/api/v1/ai-operations/latency?days=${days}`),
      api<{ rows: Row[] }>(`/api/v1/ai-operations/errors?days=${days}`),
      api<Providers>("/api/v1/ai-operations/providers"),
    ]).then(([o, u, c, l, e, p]) => {
      if (!live) return;
      setOverview(o); setSeries(u.series); setCosts(c.rows); setLatency(l.rows); setErrors(e.rows); setProviders(p); setError(null);
    }).catch((e) => live && setError(msg(e, "Could not load AI operations.")));
    return () => { live = false; };
  }, [days]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Period" htmlFor="ops-days" className="w-44">
          <Select id="ops-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={1}>Last 24 hours</option>
            <option value={7}>Last 7 days</option>
            <option value={30}>Last 30 days</option>
            <option value={90}>Last 90 days</option>
          </Select>
        </Field>
        {overview && (
          <Badge tone={overview.connected ? "success" : "warning"} className="mb-2">
            {overview.connected ? "Language model connected" : "Development mode: no language model connected"}
          </Badge>
        )}
      </div>
      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
          <CircleAlert className="size-4" aria-hidden /> {error}
        </div>
      )}
      {!overview || !providers ? (
        <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-28" />)}</div>
      ) : (
        <>
          <Totals o={overview} />
          <UsageChart series={series} />
          <ProvidersCard p={providers} canConfigure={canConfigure} onChanged={loadProviders} />
          <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
            <SimpleTable title="Cost by provider, model and purpose" empty="No successful calls in this period."
              columns={[["provider", "Provider"], ["model", "Model"], ["purpose", "Purpose"], ["calls", "Calls"], ["costUsd", "Cost"], ["unpricedCalls", "Unpriced"]]}
              rows={costs} />
            <SimpleTable title="Latency" empty="No successful calls in this period."
              columns={[["provider", "Provider"], ["model", "Model"], ["operation", "Operation"], ["calls", "Calls"], ["p50Ms", "Median"], ["p95Ms", "95th percentile"]]}
              rows={latency} />
          </div>
          <SimpleTable title="Failed and refused calls" empty="No failed or refused calls in this period."
            columns={[["provider", "Provider"], ["status", "Outcome"], ["code", "Reason"], ["calls", "Calls"], ["lastAt", "Last seen"]]}
            rows={errors} />
          <RequestHistory />
          <ul className="list-disc space-y-1 pl-5 text-xs text-fg-subtle">{overview.notes.map((t) => <li key={t}>{t}</li>)}</ul>
        </>
      )}
    </div>
  );
}

function Totals({ o }: { o: Overview }) {
  const t = o.totals;
  return (
    <section aria-label="Totals" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <Kpi label="Model calls" value={n(t.calls)} hint={`${n(t.users)} users`} />
      <Kpi label="Error rate" value={t.errorRate == null ? "—" : `${(t.errorRate * 100).toFixed(1)}%`} hint={`${n(t.failed)} failed, ${n(t.fallbacks)} fallbacks`} />
      <Kpi label="Refused before calling" value={n(t.blocked)} hint={`${n(t.blockedPersonalData)} personal-data policy, ${n(t.blockedBudget)} budget`} />
      <Kpi label="Tokens" value={n(t.inputTokens + t.outputTokens)} hint={`${n(t.inputTokens)} in, ${n(t.outputTokens)} out`} />
      <Kpi label="Estimated cost" value={usd(t.costUsd)} hint={t.unpricedCalls ? `${n(t.unpricedCalls)} calls without a price` : "All calls priced"} />
      <Kpi label="Chat latency" value={ms(t.chatLatencyMs.p50)} hint={`95th percentile ${ms(t.chatLatencyMs.p95)}`} />
    </section>
  );
}

function UsageChart({ series }: { series: Day[] }) {
  const c = useChartColors();
  const total = series.reduce((a, d) => a + d.calls, 0);
  return (
    <Card>
      <CardHeader title="Model calls per day" description="Chat and embedding calls, including failed and refused ones. UTC days." />
      <CardBody>
        {total === 0 ? <EmptyState title="No model calls in this period" description="Calls appear here as soon as search, matching, agents or answers use a model." /> : (
          <div className="h-52">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={series} margin={{ top: 4, right: 4, bottom: 0, left: -20 }}>
                <CartesianGrid vertical={false} stroke={c.grid} />
                <XAxis dataKey="day" tick={{ fontSize: 11, fill: c.tick }} tickLine={false} axisLine={false}
                  tickFormatter={(d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" })} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: c.tick }} tickLine={false} axisLine={false} />
                <Tooltip {...c.tooltip} cursor={{ fill: c.cursor }}
                  formatter={(v, _k, item) => {
                    const d = item.payload as Day;
                    return [`${n(Number(v))} (${n(d.failed)} failed, ${n(d.blocked)} refused, ${n(d.tokens)} tokens, ${usd(d.costUsd)})`, "Calls"];
                  }} />
                <Bar dataKey="calls" fill={c.series} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------------------------------- providers
function ProvidersCard({ p, canConfigure, onChanged }: { p: Providers; canConfigure: boolean; onChanged: () => Promise<void> }) {
  return (
    <Card>
      <CardHeader title="Providers and routing"
        description={p.routing.length
          ? `Calls go to ${p.routing.join(", then ")} in that order; a failed call falls back to the next. Structured answers skip providers that cannot return them.`
          : p.environmentDefault
            ? `No provider is enabled here, so the environment default (${p.environmentDefault}) is used.`
            : "No provider is enabled and no environment default is set: the platform runs in development mode."} />
      <CardBody className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-3">
          {p.providers.map((x) => <ProviderPanel key={x.provider} x={x} canConfigure={canConfigure} onChanged={onChanged} />)}
        </div>
        <p className="text-xs text-fg-subtle">
          API keys are read from the server environment only and are never stored or shown here.
          Personal data to external providers: {p.personalDataToProviders ? "allowed" : "not allowed"}.
          Daily token budget per user: {p.dailyTokenBudgetPerUser ? n(p.dailyTokenBudgetPerUser) : "none"}.
        </p>
      </CardBody>
    </Card>
  );
}

function ProviderPanel({ x, canConfigure, onChanged }: { x: Provider; canConfigure: boolean; onChanged: () => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const [checking, setChecking] = useState(false);
  const h = x.health;

  async function check() {
    setChecking(true);
    try {
      const r = await api<{ ok: boolean; errorCode: string | null; latencyMs: number | null }>(`/api/v1/ai-operations/providers/${x.provider}/check`, { method: "POST" });
      if (r.ok) toast.success(`${x.label} answered in ${ms(r.latencyMs)}`);
      else toast.error(`${x.label} check failed: ${r.errorCode}`);
      await onChanged();
    } catch (e) {
      toast.error(msg(e, "The check could not run."));
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-line p-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h3 className="font-medium text-fg">{x.label}</h3>
          <p className="text-xs text-fg-subtle">Priority {x.priority} · {x.isEnabled ? "Enabled" : "Disabled"}{x.routable ? " · in routing" : ""}</p>
        </div>
        <Badge tone={HEALTH[h.state].tone}>{HEALTH[h.state].label}</Badge>
      </div>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
        <dt className="text-fg-muted">Model</dt><dd className="truncate">{x.model ?? <span className="text-fg-subtle">Not chosen</span>}</dd>
        <dt className="text-fg-muted">API key</dt><dd>{x.keyConfigured ? "Configured" : "Not set"}</dd>
        <dt className="text-fg-muted">Structured output</dt><dd>{x.supportsStructuredOutput ? "Yes" : "No"}</dd>
        <dt className="text-fg-muted">Price per 1M tokens</dt>
        <dd>{x.inputPricePerMtokUsd == null || x.outputPricePerMtokUsd == null ? "Not set" : `$${x.inputPricePerMtokUsd} in / $${x.outputPricePerMtokUsd} out`}</dd>
        <dt className="text-fg-muted">Last {h.windowMinutes} min</dt>
        <dd>{h.calls ? `${n(h.calls)} calls, ${n(h.failed)} failed, p95 ${ms(h.p95LatencyMs)}` : "No calls"}</dd>
        <dt className="text-fg-muted">Last success</dt><dd>{ago(h.lastSuccessAt)}</dd>
        <dt className="text-fg-muted">Last check</dt>
        <dd>{h.lastCheck ? `${h.lastCheck.ok ? "OK" : h.lastCheck.errorCode} · ${ago(h.lastCheck.checkedAt)}` : "Never"}</dd>
      </dl>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={check} loading={checking} disabled={!x.keyConfigured}
          title={x.keyConfigured ? "Sends a fixed, data-free prompt" : "Add the API key to the server environment first"}>
          <Plug className="size-4" aria-hidden /> Check now
        </Button>
        {canConfigure && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(!editing)}>{editing ? "Close" : "Configure"}</Button>
        )}
      </div>
      {editing && <ProviderForm x={x} onSaved={async () => { setEditing(false); await onChanged(); }} />}
    </div>
  );
}

function ProviderForm({ x, onSaved }: { x: Provider; onSaved: () => Promise<void> }) {
  const [enabled, setEnabled] = useState(x.isEnabled);
  const [model, setModel] = useState(x.model ?? x.environmentModel ?? "");
  const [priority, setPriority] = useState(x.priority);
  const [structured, setStructured] = useState(x.supportsStructuredOutput);
  const [pin, setPin] = useState(x.inputPricePerMtokUsd?.toString() ?? "");
  const [pout, setPout] = useState(x.outputPricePerMtokUsd?.toString() ?? "");
  const [models, setModels] = useState<string[] | null>(null);
  const [saving, setSaving] = useState(false);

  async function listModels() {
    try {
      setModels(await api<string[]>(`/api/v1/ai/providers/${x.provider}/models`));
    } catch (e) {
      toast.error(msg(e, "Could not list models."));
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api(`/api/v1/ai-operations/providers/${x.provider}`, {
        method: "PATCH",
        body: {
          isEnabled: enabled, model: model.trim() || null, priority, supportsStructuredOutput: structured,
          inputPricePerMtokUsd: pin === "" ? null : Number(pin), outputPricePerMtokUsd: pout === "" ? null : Number(pout),
        },
      });
      toast.success(`${x.label} updated`);
      await onSaved();
    } catch (err) {
      toast.error(msg(err, "Could not save."));
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="space-y-3 border-t border-line pt-3">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Enabled for routing
      </label>
      <Field label="Model" htmlFor={`${x.provider}-model`}>
        <div className="flex gap-2">
          <Input id={`${x.provider}-model`} value={model} onChange={(e) => setModel(e.target.value)} list={`${x.provider}-models`} maxLength={120} />
          <Button type="button" size="sm" variant="secondary" onClick={listModels} disabled={!x.keyConfigured}><RefreshCw className="size-4" aria-hidden /></Button>
        </div>
        {models && <datalist id={`${x.provider}-models`}>{models.map((m) => <option key={m} value={m} />)}</datalist>}
      </Field>
      <div className="grid grid-cols-3 gap-2">
        <Field label="Priority" htmlFor={`${x.provider}-priority`}>
          <Select id={`${x.provider}-priority`} value={priority} onChange={(e) => setPriority(Number(e.target.value))}>
            {[1, 2, 3].map((v) => <option key={v} value={v}>{v}</option>)}
          </Select>
        </Field>
        <Field label="$ / 1M in" htmlFor={`${x.provider}-pin`}>
          <Input id={`${x.provider}-pin`} type="number" min={0} step="0.0001" value={pin} onChange={(e) => setPin(e.target.value)} />
        </Field>
        <Field label="$ / 1M out" htmlFor={`${x.provider}-pout`}>
          <Input id={`${x.provider}-pout`} type="number" min={0} step="0.0001" value={pout} onChange={(e) => setPout(e.target.value)} />
        </Field>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox checked={structured} onChange={(e) => setStructured(e.target.checked)} /> Can return structured (JSON schema) answers
      </label>
      <Button type="submit" size="sm" variant="accent" loading={saving}>Save</Button>
    </form>
  );
}

// ---------------------------------------------------------------------------------------- tables
function SimpleTable({ title, columns, rows, empty }: { title: string; columns: [string, string][]; rows: Row[]; empty: string }) {
  const fmt = (k: string, v: string | number | null) => {
    if (v == null) return "—";
    if (k === "costUsd") return usd(Number(v));
    if (k.endsWith("Ms")) return ms(Number(v));
    if (k === "lastAt") return ago(String(v));
    return typeof v === "number" ? n(v) : v;
  };
  return (
    <Card>
      <CardHeader title={title} />
      <CardBody>
        {rows.length === 0 ? <p className="text-sm text-fg-muted">{empty}</p> : (
          <Table>
            <THead><tr>{columns.map(([k, l]) => <TH key={k}>{l}</TH>)}</tr></THead>
            <tbody>{rows.map((r, i) => <TR key={i}>{columns.map(([k]) => <TD key={k} className="tabular-nums">{fmt(k, r[k])}</TD>)}</TR>)}</tbody>
          </Table>
        )}
      </CardBody>
    </Card>
  );
}

function RequestHistory() {
  const [rows, setRows] = useState<Request[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [status, setStatus] = useState("");
  const [operation, setOperation] = useState("");
  const limit = 25;

  useEffect(() => {
    const q = new URLSearchParams({ limit: String(limit), offset: String(offset) });
    if (status) q.set("status", status);
    if (operation) q.set("operation", operation);
    api<{ rows: Request[]; total: number }>(`/api/v1/ai-operations/requests?${q}`)
      .then((r) => { setRows(r.rows); setTotal(r.total); })
      .catch((e) => toast.error(msg(e, "Could not load the request history.")));
  }, [offset, status, operation]);

  return (
    <Card>
      <CardHeader title="Request history" description="Metadata for each call. Prompts and answers are never stored." />
      <CardBody className="space-y-3">
        <div className="flex flex-wrap gap-3">
          <Field label="Outcome" htmlFor="req-status" className="w-40">
            <Select id="req-status" value={status} onChange={(e) => { setOffset(0); setStatus(e.target.value); }}>
              <option value="">All</option><option value="success">Succeeded</option><option value="error">Failed</option><option value="blocked">Refused</option>
            </Select>
          </Field>
          <Field label="Operation" htmlFor="req-op" className="w-40">
            <Select id="req-op" value={operation} onChange={(e) => { setOffset(0); setOperation(e.target.value); }}>
              <option value="">All</option><option value="chat">Chat</option><option value="embedding">Embedding</option>
            </Select>
          </Field>
        </div>
        {rows.length === 0 ? <p className="text-sm text-fg-muted">No requests match.</p> : (
          <Table>
            <THead><tr><TH>When</TH><TH>Purpose</TH><TH>Provider / model</TH><TH>Outcome</TH><TH className="text-right">Tokens</TH>
              <TH className="text-right">Latency</TH><TH className="text-right">Cost</TH><TH>Request</TH></tr></THead>
            <tbody>
              {rows.map((r) => (
                <TR key={r.id}>
                  <TD className="whitespace-nowrap">{ago(r.createdAt)}</TD>
                  <TD>{r.purpose}{r.containsPersonalData && <Badge tone="info" className="ml-2">Personal data</Badge>}</TD>
                  <TD>{r.provider} · {r.model}{r.fallbackFrom && <span className="block text-xs text-fg-subtle">after {r.fallbackFrom} failed</span>}</TD>
                  <TD><Badge tone={STATUS[r.status]}>{r.status}</Badge>{r.errorCode && <span className="block text-xs text-fg-subtle">{r.errorCode}</span>}</TD>
                  <TD className="text-right tabular-nums">{n(r.inputTokens + r.outputTokens)}</TD>
                  <TD className="text-right tabular-nums">{ms(r.latencyMs)}</TD>
                  <TD className="text-right tabular-nums">{usd(r.costUsd)}</TD>
                  <TD className="font-mono text-xs text-fg-subtle">{r.requestId?.slice(0, 12) ?? "—"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
        <div className="flex items-center justify-between text-sm text-fg-muted">
          <span>{total ? `${offset + 1}–${Math.min(offset + limit, total)} of ${n(total)}` : ""}</span>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={offset === 0} onClick={() => setOffset(Math.max(0, offset - limit))}>Previous</Button>
            <Button size="sm" variant="secondary" disabled={offset + limit >= total} onClick={() => setOffset(offset + limit)}>Next</Button>
          </div>
        </div>
      </CardBody>
    </Card>
  );
}
