import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

export function Card({ className, ...props }: React.ComponentProps<"div">) {
  return <div data-slot="card" className={cn("rounded-lg border border-glass bg-surface/95 shadow-sm ring-1 ring-ink-150/70", className)} {...props} />;
}

export function CardHeader({ className, title, description, action }: { className?: string; title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className={cn("flex items-start justify-between gap-4 border-b border-line px-5 py-4", className)}>
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold text-fg">{title}</h3>
        {description && <p className="mt-0.5 text-[13px] text-fg-muted">{description}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function CardBody({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

const badgeVariants = cva("inline-flex items-center gap-1 rounded-xs px-1.5 py-0.5 text-2xs font-medium ring-1 ring-inset whitespace-nowrap", {
  variants: {
    tone: {
      neutral: "bg-ink-100 text-ink-700 ring-ink-200",
      brand: "bg-brand-50 text-brand-800 ring-brand-200",
      success: "bg-success-50 text-success-700 ring-success-600/20",
      warning: "bg-warning-50 text-warning-700 ring-warning-600/25",
      danger: "bg-danger-50 text-danger-700 ring-danger-600/20",
      info: "bg-info-50 text-info-600 ring-info-600/20",
      navy: "bg-navy-900 text-on-accent ring-navy-900",
    },
  },
  defaultVariants: { tone: "neutral" },
});

export function Badge({ className, tone, ...props }: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return <span className={cn(badgeVariants({ tone }), className)} {...props} />;
}

export function Skeleton({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      aria-hidden
      className={cn(
        "rounded-md bg-ink-100 bg-[linear-gradient(90deg,transparent,rgb(255_255_255/0.6),transparent)] midnight:bg-[linear-gradient(90deg,transparent,rgb(210_200_240/0.08),transparent)] bg-[length:400px_100%] bg-no-repeat animate-shimmer",
        className,
      )}
      {...props}
    />
  );
}

export function Separator({ className }: { className?: string }) {
  return <hr className={cn("border-line", className)} />;
}

export function Avatar({ name, className, src }: { name: string; className?: string; src?: string | null }) {
  const letters = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
  // Deterministic, muted hue per name.
  const hue = [...name].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);
  return src ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={src} alt="" className={cn("size-8 rounded-full object-cover", className)} />
  ) : (
    <span
      aria-hidden
      className={cn("inline-flex size-8 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold text-white", className)}
      style={{ background: `hsl(${hue} 35% 38%)` }}
    >
      {letters}
    </span>
  );
}

export function EmptyState({ icon, title, description, action, className }: { icon?: React.ReactNode; title: string; description?: string; action?: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      {icon && <div className="mb-3 flex size-12 items-center justify-center rounded-xl bg-gradient-to-br from-brand-50 via-pink/60 to-sky/70 text-brand-700 shadow-xs [&_svg]:size-5">{icon}</div>}
      <p className="text-sm font-semibold text-fg">{title}</p>
      {description && <p className="mt-1 max-w-sm text-[13px] text-fg-muted">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Progress({ value, className, label }: { value: number; className?: string; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className={cn("h-2 w-full overflow-hidden rounded-full bg-ink-150", className)} role="progressbar" aria-valuenow={v} aria-valuemin={0} aria-valuemax={100} aria-label={label}>
      <div className="h-full rounded-full bg-gradient-to-r from-brand-400 via-brand-500 to-blush transition-[width] duration-700 ease-out" style={{ width: `${v}%` }} />
    </div>
  );
}
