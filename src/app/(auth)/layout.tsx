import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="relative hidden overflow-hidden bg-navy-900 p-12 text-white lg:flex lg:flex-col">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_20%_10%,rgb(91_99_240/0.22),transparent_70%)]" />
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(rgb(255_255_255/0.035)_1px,transparent_1px),linear-gradient(90deg,rgb(255_255_255/0.035)_1px,transparent_1px)] bg-[size:48px_48px]" />
        <Link href="/" className="relative">
          <Logo inverted />
        </Link>
        <div className="relative mt-auto max-w-md">
          <p className="font-display text-3xl font-semibold leading-tight tracking-tight">
            Hiring, sourcing and placements in one accountable workspace.
          </p>
          <p className="mt-4 text-sm leading-relaxed text-white/65">
            Candidates control who sees them. Recruiters work only on what they are assigned. Every sensitive action is recorded.
          </p>
          <dl className="mt-10 grid grid-cols-3 gap-6 border-t border-white/10 pt-6 text-sm">
            {[
              ["Role-based", "portals for 9 user types"],
              ["Audited", "access to candidate data"],
              ["Private", "candidate blocking built in"],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="font-semibold">{t}</dt>
                <dd className="mt-1 text-white/55">{d}</dd>
              </div>
            ))}
          </dl>
        </div>
      </aside>
      <main className="flex flex-col px-6 py-10 sm:px-12">
        <Link href="/" className="lg:hidden">
          <Logo />
        </Link>
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-10">{children}</div>
        <p className="text-center text-xs text-fg-subtle">© {new Date().getFullYear()} Talentra · [CONFIRM: legal entity]</p>
      </main>
    </div>
  );
}
