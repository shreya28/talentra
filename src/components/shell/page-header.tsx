import Link from "next/link";
import { ChevronRight } from "lucide-react";
import { PageKairi, PageKairiLine } from "@/components/kairi/page-kairi";

export function PageHeader({
  title,
  description,
  actions,
  breadcrumbs,
  kairi = true,
}: {
  title: string;
  /** Kairi says hello at the top of the page. Off where the page already has its own Kairi card. */
  kairi?: boolean;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  breadcrumbs?: { label: string; href?: string }[];
}) {
  return (
    <div className="mb-6">
      {breadcrumbs && breadcrumbs.length > 0 && (
        <nav aria-label="Breadcrumb" className="mb-2">
          <ol className="flex flex-wrap items-center gap-1 text-xs text-fg-muted">
            {breadcrumbs.map((b, i) => (
              <li key={i} className="flex items-center gap-1">
                {i > 0 && <ChevronRight className="size-3 text-fg-subtle" aria-hidden />}
                {b.href ? (
                  <Link href={b.href} className="hover:text-fg">
                    {b.label}
                  </Link>
                ) : (
                  <span aria-current="page" className="text-ink-700">{b.label}</span>
                )}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className={kairi ? "pastel-wash relative overflow-hidden rounded-2xl border border-glass px-4 py-4 shadow-xs ring-1 ring-brand-100/70 sm:px-5 classic:ring-ink-150 midnight:ring-glass" : undefined}>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-center gap-3.5">
            {kairi && <PageKairi />}
            <div className="min-w-0">
              <h1 className="font-display text-[26px] font-bold leading-tight tracking-tight text-fg">{title}</h1>
              {description && <p className="mt-1 text-sm text-fg-muted">{description}</p>}
              {kairi && <PageKairiLine />}
            </div>
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
      </div>
    </div>
  );
}

const STAT_TINTS = ["from-brand-50 to-surface", "from-pink/45 to-surface", "from-mint/50 to-surface", "from-butter/55 to-surface", "from-sky/55 to-surface", "from-peach/50 to-surface"];

export function StatCard({ label, value, hint, trend, tint }: { label: string; value: React.ReactNode; hint?: string; trend?: { value: string; positive: boolean }; tint?: number }) {
  // A stable pastel per label so tiles in a row get different, consistent tints.
  const t = tint ?? [...label].reduce((h, c) => (h + c.charCodeAt(0)) % STAT_TINTS.length, 0);
  return (
    <div data-slot="stat" className={`rounded-lg border border-glass bg-gradient-to-br ${STAT_TINTS[t]} px-4 py-3.5 shadow-sm ring-1 ring-ink-150/70 transition-transform duration-200 hover:-translate-y-0.5`}>
      <p className="text-xs font-semibold text-fg-muted">{label}</p>
      <div className="mt-1.5 flex items-baseline gap-2">
        <span className="font-display text-[26px] font-bold tabular text-fg">{value}</span>
        {trend && (
          <span className={trend.positive ? "text-xs font-medium text-success-700" : "text-xs font-medium text-danger-700"}>{trend.value}</span>
        )}
      </div>
      {hint && <p className="mt-0.5 text-xs text-fg-subtle">{hint}</p>}
    </div>
  );
}
