"use client";

import { useChartColors } from "@/lib/chart-colors";
import { useEffect, useState } from "react";
import { formatDistanceToNowStrict } from "date-fns";
import { CircleAlert, Info, TrendingDown, TrendingUp } from "lucide-react";
import {
  Area, Bar, BarChart, CartesianGrid, Cell, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import { Badge, Card, CardBody, CardHeader, EmptyState, Progress, Skeleton } from "@/components/ui/surface";
import { Field, Select } from "@/components/ui/form-controls";
import { Table, TD, TH, THead, TR } from "@/components/ui/data-table";
import { api, ApiClientError } from "@/lib/api/client";

// ------------------------------------------------------------------------------------------- types
type Rate = { numerator: number; denominator: number; rate: number | null; low: number | null; high: number | null; enough: boolean };
type Scope = { kind: "platform" | "organisation"; organisationId: string | null; organisationName: string | null };
type Freshness = { asOf: string | null; neverLoaded: string[] };
type Step = Rate & { from: string; to: string; reachedFrom: number; awaiting: number; medianDays: number | null };
type Insights = {
  scope: Scope; days: number; freshness: Freshness; notes: string[];
  observed: {
    applications: number; inProgress: number; hires: number; medianDaysToHire: number | null; offerAcceptance: Rate;
    interviewsScheduled: number; interviewsCompleted: number; averageInterviewRating: number | null;
    openJobs: number; openPositions: number; rejected: number; withdrawn: number;
    funnel: { stage: string; reached: number }[]; steps: Step[];
    bottleneck: { from: string; to: string; rate: number; clearlyLowest: boolean } | null;
  };
  estimates: { progression: (Rate & { stage: string })[]; method: string };
  organisations?: { organisationId: string; name: string; openJobs: number; applications: number; hires: number;
    shortlistRate: Rate; medianDaysToHire: number | null }[];
};
type Month = { month: string; partial: boolean; beforeHistory: boolean; applications: number; shortlisted: number;
  interviews: number; offers: number; hires: number; jobsPublished: number; medianDaysToHire: number | null };
type Trends = { series: Month[]; notes: string[]; historyStarts: string | null };
type Skill = { skillId: string; skill: string; openJobs: number; openPositions: number; jobsPublished: number; applications: number;
  candidates: number; candidatesPerPosition: number | null; shortage: boolean; trend: "rising" | "falling" | "steady" | "insufficient" };
type Demand = { skills: Skill[]; trendAvailable: boolean; historyStarts: string | null; definitions: Record<string, string> };
type Fc = { state: "available" | "insufficient_history" | "too_sparse"; reason: string; periodsAvailable: number; periodsRequired: number;
  method: string | null; points: { period: string; value: number; low: number; high: number }[];
  backtest: { periods: number; mae: number; naiveMae: number; beatsNaive: boolean } | null;
  drift: { checked: boolean; shift: boolean; earlierMean?: number; recentMean?: number } | null };
type Series = { history: { period: string; value: number }[]; forecast: Fc };
type Forecast = { state: Fc["state"]; series: { applications: Series; hires: Series };
  skills: (Series & { skillId: string; skill: string })[]; method: Record<string, string>; limitations: string[] };

// ---------------------------------------------------------------------------------------- helpers
const n = (v: number) => v.toLocaleString("en-IN");
const pct = (v: number | null) => (v == null ? "—" : `${Math.round(v * 100)}%`);
const STAGE: Record<string, string> = { applied: "Applied", shortlisted: "Shortlisted", interview: "Interview", offered: "Offered", joined: "Joined" };
const monthLabel = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });
const dayLabel = (iso: string) => new Date(iso + "T00:00:00Z").toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "UTC" });
const message = (e: unknown, fallback: string) => (e instanceof ApiClientError ? e.message : fallback);

function interval(r: Rate) {
  if (r.denominator === 0) return "No data";
  if (!r.enough) return `Small sample (${n(r.denominator)})`;
  return `${pct(r.low)} – ${pct(r.high)}`;
}

// -------------------------------------------------------------------------------------- workspace
export function WorkforceWorkspace({ platform }: { platform: boolean }) {
  const [days, setDays] = useState(180);
  const [org, setOrg] = useState("");
  const [orgs, setOrgs] = useState<{ id: string; name: string }[]>([]);
  const [insights, setInsights] = useState<Insights | null>(null);
  const [trends, setTrends] = useState<Trends | null>(null);
  const [demand, setDemand] = useState<Demand | null>(null);
  const [forecast, setForecast] = useState<Forecast | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let live = true;
    const q = org ? `&organisationId=${org}` : "";
    Promise.all([
      api<Insights>(`/api/v1/workforce/insights?days=${days}${q}`),
      api<Trends>(`/api/v1/workforce/recruitment-trends?months=12${q}`),
      api<Demand>(`/api/v1/workforce/skill-demand?days=${days}&limit=25${q}`),
      api<Forecast>(`/api/v1/workforce/forecast?${q.slice(1)}`),
    ]).then(([i, t, d, f]) => {
      if (!live) return;
      setInsights(i); setTrends(t); setDemand(d); setForecast(f); setError(null);
      if (i.organisations && !org) setOrgs(i.organisations.map((o) => ({ id: o.organisationId, name: o.name })));
    }).catch((e) => live && setError(message(e, "Could not load workforce intelligence.")));
    return () => { live = false; };
  }, [days, org]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end gap-4">
        <Field label="Period" htmlFor="wf-days" className="w-44">
          <Select id="wf-days" value={days} onChange={(e) => setDays(Number(e.target.value))}>
            <option value={90}>Last 90 days</option>
            <option value={180}>Last 180 days</option>
            <option value={365}>Last 12 months</option>
          </Select>
        </Field>
        {platform && (
          <Field label="Organisation" htmlFor="wf-org" className="w-64">
            <Select id="wf-org" value={org} onChange={(e) => setOrg(e.target.value)}>
              <option value="">Whole platform</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </Select>
          </Field>
        )}
        {insights && <FreshnessNote f={insights.freshness} />}
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 rounded-lg bg-danger-50 px-4 py-3 text-sm text-danger-700">
          <CircleAlert className="size-4" aria-hidden /> {error}
        </div>
      )}

      {!insights ? <Loading /> : (
        <>
          <Kpis i={insights} />
          <div className="grid gap-6 xl:grid-cols-5">
            <FunnelCard i={insights} />
            <ProgressionCard i={insights} />
          </div>
          {trends && <TrendsCard t={trends} />}
          {demand && <DemandCard d={demand} />}
          {forecast && <ForecastCard f={forecast} />}
          {insights.organisations && <OrganisationsCard i={insights} />}
        </>
      )}
    </div>
  );
}

function Loading() {
  return <div className="grid gap-4 sm:grid-cols-3">{[0, 1, 2].map((k) => <Skeleton key={k} className="h-28" />)}</div>;
}

function FreshnessNote({ f }: { f: Freshness }) {
  if (!f.asOf) {
    return <p className="pb-2 text-sm text-warning-700">The warehouse has not been loaded yet, so there is nothing to show.</p>;
  }
  return (
    <p className="pb-2 text-sm text-fg-muted">
      Warehouse data as of {formatDistanceToNowStrict(new Date(f.asOf))} ago
      {f.neverLoaded.length > 0 && <span className="text-warning-700"> · not yet loaded: {f.neverLoaded.join(", ")}</span>}
    </p>
  );
}

// ------------------------------------------------------------------------------------------- KPIs
function Kpi({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card>
      <CardBody className="space-y-1">
        <p className="text-sm text-fg-muted">{label}</p>
        <p className="text-2xl font-semibold tabular-nums text-fg">{value}</p>
        {hint && <p className="text-xs text-fg-subtle">{hint}</p>}
      </CardBody>
    </Card>
  );
}

function Kpis({ i }: { i: Insights }) {
  const o = i.observed;
  return (
    <section aria-label="Observed figures" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
      <Kpi label="Applications" value={n(o.applications)} hint={`${n(o.inProgress)} still in progress`} />
      <Kpi label="Hires" value={n(o.hires)} hint="Joined in the period" />
      <Kpi label="Median days to hire" value={o.medianDaysToHire == null ? "—" : String(o.medianDaysToHire)} hint="Application to joining" />
      <Kpi label="Offer acceptance" value={pct(o.offerAcceptance.rate)} hint={`95% range: ${interval(o.offerAcceptance)}`} />
      <Kpi label="Open positions" value={n(o.openPositions)} hint={`Across ${n(o.openJobs)} published jobs`} />
      <Kpi label="Interviews completed" value={n(o.interviewsCompleted)}
        hint={o.averageInterviewRating == null ? `${n(o.interviewsScheduled)} scheduled` : `Average rating ${o.averageInterviewRating} of 5`} />
    </section>
  );
}

// ----------------------------------------------------------------------------------------- funnel
function FunnelCard({ i }: { i: Insights }) {
  const c = useChartColors();
  const o = i.observed;
  const top = Math.max(1, o.funnel[0]?.reached ?? 1);
  const b = o.bottleneck;
  return (
    <Card className="xl:col-span-3">
      <CardHeader title="Hiring funnel" description={`Applications made in the last ${i.days} days, by the furthest stage reached. Observed.`} />
      <CardBody className="space-y-5">
        <ol className="space-y-2">
          {o.funnel.map((s) => (
            <li key={s.stage} className="grid grid-cols-[6.5rem_1fr_3.5rem] items-center gap-3 text-sm">
              <span className="text-fg-muted">{STAGE[s.stage]}</span>
              <span className="h-5 rounded-r bg-ink-100" aria-hidden>
                <span className="block h-5 rounded-r" style={{ width: `${(100 * s.reached) / top}%`, background: c.series }} />
              </span>
              <span className="text-right font-medium tabular-nums">{n(s.reached)}</span>
            </li>
          ))}
        </ol>
        <Table>
          <THead><tr><TH>Step</TH><TH className="text-right">Conversion</TH><TH>95% range</TH><TH className="text-right">Awaiting decision</TH><TH className="text-right">Median days</TH></tr></THead>
          <tbody>
            {o.steps.map((s) => (
              <TR key={s.to}>
                <TD className="whitespace-nowrap">{STAGE[s.from]} → {STAGE[s.to]}</TD>
                <TD className="text-right tabular-nums">{pct(s.rate)}</TD>
                <TD className="whitespace-nowrap text-fg-muted">{interval(s)}</TD>
                <TD className="text-right tabular-nums">{n(s.awaiting)}</TD>
                <TD className="text-right tabular-nums">{s.medianDays ?? "—"}</TD>
              </TR>
            ))}
          </tbody>
        </Table>
        {b && (
          <p className="text-sm text-fg-muted">
            Lowest conversion: <span className="font-medium text-fg">{STAGE[b.from]} → {STAGE[b.to]}</span> ({pct(b.rate)}).{" "}
            {b.clearlyLowest ? "It is clearly lower than the other steps." : "It is not clearly lower than the other steps, so no single bottleneck stands out."}
          </p>
        )}
        <ul className="list-disc space-y-1 pl-5 text-xs text-fg-subtle">{i.notes.map((t) => <li key={t}>{t}</li>)}</ul>
      </CardBody>
    </Card>
  );
}

function ProgressionCard({ i }: { i: Insights }) {
  return (
    <Card className="xl:col-span-2">
      <CardHeader title="Chance of joining from each stage"
        description="An estimate from past outcomes, for planning. It is never applied to an individual candidate."
        action={<Badge tone="info">Estimate</Badge>} />
      <CardBody className="space-y-4">
        <ul className="space-y-3">
          {i.estimates.progression.map((p) => (
            <li key={p.stage} className="text-sm">
              <div className="flex items-baseline justify-between gap-3">
                <span className="text-fg-muted">From {STAGE[p.stage]}</span>
                <span className="font-medium tabular-nums">{p.enough ? pct(p.rate) : "Not enough data"}</span>
              </div>
              <p className="text-xs text-fg-subtle">
                {p.enough ? `95% range ${pct(p.low)} – ${pct(p.high)}, from ${n(p.denominator)} resolved applications`
                  : `Only ${n(p.denominator)} resolved applications reached this stage`}
              </p>
            </li>
          ))}
        </ul>
        <p className="flex gap-2 text-xs text-fg-subtle"><Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />{i.estimates.method}</p>
      </CardBody>
    </Card>
  );
}

// ----------------------------------------------------------------------------------------- trends
function MonthBars({ data, field, label }: { data: Month[]; field: "applications" | "hires" | "jobsPublished"; label: string }) {
  const c = useChartColors();
  return (
    <figure className="space-y-2">
      <figcaption className="text-sm font-medium text-fg">{label}</figcaption>
      <div className="h-40">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 4, right: 4, bottom: 0, left: -24 }} barCategoryGap={2}>
            <CartesianGrid vertical={false} stroke={c.grid} />
            <XAxis dataKey="month" tickFormatter={monthLabel} tick={{ fontSize: 11, fill: c.tick }} tickLine={false} axisLine={false} interval="preserveStartEnd" />
            <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: c.tick }} tickLine={false} axisLine={false} />
            <Tooltip {...c.tooltip} cursor={{ fill: c.cursor }}
              formatter={(v) => [n(Number(v)), label]}
              labelFormatter={(m) => {
                const row = data.find((d) => d.month === m);
                return `${monthLabel(String(m))}${row?.partial ? " (month so far)" : ""}${row?.beforeHistory ? " (before history starts)" : ""}`;
              }} />
            <Bar dataKey={field} radius={[4, 4, 0, 0]} isAnimationActive={false}>
              {data.map((d) => <Cell key={d.month} fill={c.series} fillOpacity={d.partial ? 0.45 : 1} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function TrendsCard({ t }: { t: Trends }) {
  const [table, setTable] = useState(false);
  return (
    <Card>
      <CardHeader title="Recruitment trends" description="The last 12 calendar months. Observed. The paler bar is the current month so far."
        action={<button type="button" className="text-sm font-medium text-brand-700 hover:underline" onClick={() => setTable(!table)}>
          {table ? "Show charts" : "Show table"}</button>} />
      <CardBody className="space-y-3">
        {table ? (
          <Table>
            <THead><tr><TH>Month</TH>{["Applications", "Shortlisted", "Interviews", "Offers", "Hires", "Jobs published", "Median days to hire"].map((h) =>
              <TH key={h} className="text-right">{h}</TH>)}</tr></THead>
            <tbody>
              {t.series.map((m) => (
                <TR key={m.month}>
                  <TD>{monthLabel(m.month)}{m.partial ? " (so far)" : ""}</TD>
                  {[m.applications, m.shortlisted, m.interviews, m.offers, m.hires, m.jobsPublished].map((v, k) =>
                    <TD key={k} className="text-right tabular-nums">{n(v)}</TD>)}
                  <TD className="text-right tabular-nums">{m.medianDaysToHire ?? "—"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        ) : (
          <div className="grid gap-6 md:grid-cols-3">
            <MonthBars data={t.series} field="applications" label="Applications" />
            <MonthBars data={t.series} field="hires" label="Hires" />
            <MonthBars data={t.series} field="jobsPublished" label="Jobs published" />
          </div>
        )}
        <p className="text-xs text-fg-subtle">
          {t.historyStarts ? `History starts ${new Date(t.historyStarts).toLocaleDateString("en-IN", { month: "long", year: "numeric" })}; earlier months are empty, not zero activity. ` : ""}
          {t.notes.join(" ")}
        </p>
      </CardBody>
    </Card>
  );
}

// ---------------------------------------------------------------------------------- skill demand
const TREND: Record<Skill["trend"], { label: string; tone: "success" | "warning" | "neutral"; icon?: React.ReactNode }> = {
  rising: { label: "Rising", tone: "success", icon: <TrendingUp className="size-3" aria-hidden /> },
  falling: { label: "Falling", tone: "warning", icon: <TrendingDown className="size-3" aria-hidden /> },
  steady: { label: "Steady", tone: "neutral" },
  insufficient: { label: "Not enough data", tone: "neutral" },
};

function DemandCard({ d }: { d: Demand }) {
  return (
    <Card>
      <CardHeader title="Skill demand and supply" description="Skills asked for in published jobs, against candidates employers can see. Observed." />
      <CardBody className="space-y-3">
        {d.skills.length === 0 ? <EmptyState title="No skill demand yet" description="No published jobs list skills in this period." /> : (
          <Table>
            <THead><tr>
              <TH>Skill</TH><TH className="text-right">Open jobs</TH><TH className="text-right">Open positions</TH>
              <TH className="text-right">Jobs published</TH><TH className="text-right">Applications</TH>
              <TH className="text-right">Visible candidates</TH><TH className="text-right">Per position</TH><TH>Supply</TH><TH>Trend</TH>
            </tr></THead>
            <tbody>
              {d.skills.map((s) => (
                <TR key={s.skillId}>
                  <TD className="font-medium">{s.skill}</TD>
                  <TD className="text-right tabular-nums">{n(s.openJobs)}</TD>
                  <TD className="text-right tabular-nums">{n(s.openPositions)}</TD>
                  <TD className="text-right tabular-nums">{n(s.jobsPublished)}</TD>
                  <TD className="text-right tabular-nums">{n(s.applications)}</TD>
                  <TD className="text-right tabular-nums">{n(s.candidates)}</TD>
                  <TD className="text-right tabular-nums">{s.candidatesPerPosition ?? "—"}</TD>
                  <TD>{s.openPositions === 0 ? <span className="text-fg-subtle">—</span>
                    : s.shortage ? <Badge tone="warning">Shortage</Badge> : <Badge tone="success">Adequate</Badge>}</TD>
                  <TD><Badge tone={TREND[s.trend].tone} className="gap-1">{TREND[s.trend].icon}{TREND[s.trend].label}</Badge></TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
        <dl className="grid gap-1 text-xs text-fg-subtle">
          {Object.entries(d.definitions).map(([k, v]) => (
            <div key={k}><dt className="inline font-medium capitalize">{k}: </dt><dd className="inline">{v}</dd></div>
          ))}
          {!d.trendAvailable && d.historyStarts && (
            <div>Job history starts {new Date(d.historyStarts).toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric" })},
              after the start of this period, so no trend is claimed. Try a shorter period.</div>
          )}
        </dl>
      </CardBody>
    </Card>
  );
}

// -------------------------------------------------------------------------------------- forecast
const STATE: Record<Fc["state"], { label: string; tone: "success" | "neutral" | "warning" }> = {
  available: { label: "Forecast available", tone: "success" },
  insufficient_history: { label: "Not enough history", tone: "neutral" },
  too_sparse: { label: "Too few events", tone: "warning" },
};

function ForecastChart({ s, label }: { s: Series; label: string }) {
  const c = useChartColors();
  const data = [
    ...s.history.slice(-16).map((h) => ({ period: h.period, observed: h.value })),
    ...s.forecast.points.map((p) => ({ period: p.period, forecast: p.value, band: [p.low, p.high] as [number, number] })),
  ];
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <ComposedChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -20 }}>
          <CartesianGrid vertical={false} stroke={c.grid} />
          <XAxis dataKey="period" tickFormatter={dayLabel} tick={{ fontSize: 11, fill: c.tick }} tickLine={false} axisLine={false} />
          <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: c.tick }} tickLine={false} axisLine={false} />
          <Tooltip {...c.tooltip} labelFormatter={(p) => `Week of ${dayLabel(String(p))}`}
            formatter={(v, name) => [Array.isArray(v) ? `${v[0]} – ${v[1]}` : String(v),
              name === "band" ? "80% range (estimate)" : name === "forecast" ? `${label} (estimate)` : `${label} (observed)`]} />
          <Area dataKey="band" stroke="none" fill={c.series} fillOpacity={0.12} isAnimationActive={false} />
          <Line dataKey="observed" stroke={c.series} strokeWidth={2} dot={false} isAnimationActive={false} />
          <Line dataKey="forecast" stroke={c.series} strokeWidth={2} strokeDasharray="5 4" dot={{ r: 4 }} isAnimationActive={false} />
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}

function SeriesForecast({ s, label, unit }: { s: Series; label: string; unit: string }) {
  const f = s.forecast;
  return (
    <div className="space-y-3 rounded-lg border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-sm font-medium text-fg">{label}</h3>
        <Badge tone={STATE[f.state].tone}>{STATE[f.state].label}</Badge>
      </div>
      {f.state === "available" ? (
        <>
          <ForecastChart s={s} label={label} />
          <p className="text-xs text-fg-subtle">
            Solid line: observed. Dashed line and shaded band: estimate with an 80% range. Model: {f.method === "trend" ? "linear trend" : "recent level"}.
            {f.backtest && ` Backtest error ${f.backtest.mae} per ${unit} against ${f.backtest.naiveMae} for repeating the previous ${unit}`}
            {f.backtest && !f.backtest.beatsNaive && " — no better than that simple baseline"}.
          </p>
          {f.drift?.shift && (
            <p className="flex gap-2 text-xs text-warning-700"><CircleAlert className="size-3.5 shrink-0" aria-hidden />
              Recent {unit}s differ markedly from earlier ones (mean {f.drift.recentMean} against {f.drift.earlierMean}). Treat this forecast with extra caution.</p>
          )}
        </>
      ) : (
        <div className="space-y-2">
          <p className="text-sm text-fg-muted">{f.reason}</p>
          {f.state === "insufficient_history" && (
            <Progress value={Math.min(100, (100 * f.periodsAvailable) / f.periodsRequired)}
              label={`${f.periodsAvailable} of ${f.periodsRequired} ${unit}s of history`} />
          )}
        </div>
      )}
    </div>
  );
}

function ForecastCard({ f }: { f: Forecast }) {
  return (
    <Card>
      <CardHeader title="Forecasts" description="Shown only when the history supports one. No external market data is used."
        action={<Badge tone="info">Estimate</Badge>} />
      <CardBody className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <SeriesForecast s={f.series.applications} label="Weekly applications" unit="week" />
          <SeriesForecast s={f.series.hires} label="Weekly hires" unit="week" />
        </div>
        {f.skills.length > 0 && (
          <div className="space-y-2">
            <h3 className="text-sm font-medium text-fg">Skill demand (jobs published per month, most requested skills)</h3>
            <Table>
              <THead><tr><TH>Skill</TH><TH>State</TH><TH>Next month</TH><TH>Detail</TH></tr></THead>
              <tbody>
                {f.skills.map((s) => {
                  const next = s.forecast.points[0];
                  return (
                    <TR key={s.skillId}>
                      <TD className="font-medium">{s.skill}</TD>
                      <TD><Badge tone={STATE[s.forecast.state].tone}>{STATE[s.forecast.state].label}</Badge></TD>
                      <TD className="tabular-nums">{next ? `${next.value} (${next.low} – ${next.high})` : "—"}</TD>
                      <TD className="text-fg-muted">{s.forecast.state === "available" ? `${s.forecast.method} model` : s.forecast.reason}</TD>
                    </TR>
                  );
                })}
              </tbody>
            </Table>
          </div>
        )}
        <details className="text-sm">
          <summary className="cursor-pointer font-medium text-fg">How forecasts are made, and their limits</summary>
          <dl className="mt-2 grid gap-1 text-xs text-fg-muted">
            {Object.entries(f.method).map(([k, v]) => (
              <div key={k}><dt className="inline font-medium capitalize">{k}: </dt><dd className="inline">{v}</dd></div>
            ))}
          </dl>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-fg-muted">{f.limitations.map((l) => <li key={l}>{l}</li>)}</ul>
        </details>
      </CardBody>
    </Card>
  );
}

// --------------------------------------------------------------------------------- organisations
function OrganisationsCard({ i }: { i: Insights }) {
  const rows = i.organisations ?? [];
  return (
    <Card>
      <CardHeader title="Organisations" description={`Hiring performance by employer, last ${i.days} days. Observed.`} />
      <CardBody>
        {rows.length === 0 ? <EmptyState title="No organisation activity" description="No organisation has jobs or applications in this period." /> : (
          <Table>
            <THead><tr><TH>Organisation</TH><TH className="text-right">Open jobs</TH><TH className="text-right">Applications</TH>
              <TH className="text-right">Shortlisted</TH><TH className="text-right">Hires</TH><TH className="text-right">Median days to hire</TH></tr></THead>
            <tbody>
              {rows.map((r) => (
                <TR key={r.organisationId}>
                  <TD className="font-medium">{r.name}</TD>
                  <TD className="text-right tabular-nums">{n(r.openJobs)}</TD>
                  <TD className="text-right tabular-nums">{n(r.applications)}</TD>
                  <TD className="text-right tabular-nums">{r.shortlistRate.enough ? pct(r.shortlistRate.rate) : `${pct(r.shortlistRate.rate)}*`}</TD>
                  <TD className="text-right tabular-nums">{n(r.hires)}</TD>
                  <TD className="text-right tabular-nums">{r.medianDaysToHire ?? "—"}</TD>
                </TR>
              ))}
            </tbody>
          </Table>
        )}
        <p className="mt-3 text-xs text-fg-subtle">* Fewer than 30 applications, so the rate is not reliable.</p>
      </CardBody>
    </Card>
  );
}
