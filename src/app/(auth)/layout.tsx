import Link from "next/link";
import { Logo } from "@/components/brand/logo";
import { Kairi } from "@/components/kairi/kairi-character";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-[1fr_minmax(0,560px)]">
      <aside className="pastel-wash relative m-3 hidden overflow-hidden rounded-xl border border-white p-12 text-fg shadow-sm lg:flex lg:flex-col">
        <span aria-hidden className="animate-drift pointer-events-none absolute right-16 top-28 size-40 rounded-full bg-white/50 blur-2xl" />
        <Link href="/" className="relative w-fit rounded-md">
          <Logo />
        </Link>
        <div className="relative mx-auto my-8 flex flex-col items-center">
          <div className="kairi-bubble relative mb-3 max-w-xs rounded-xl border border-white bg-white/90 px-4 py-3 text-center text-[14px] font-medium text-fg shadow-md">
            Hey superstar! I&apos;m Kairi. Ready to make some career magic?
            <span aria-hidden className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 border-b border-r border-white bg-white" />
          </div>
          <Kairi expression="happy" size={190} waving followPointer label="Kairi waving hello" />
        </div>
        <div className="relative mt-auto max-w-md">
          <p className="font-display text-3xl font-extrabold leading-tight tracking-tight">
            Your career journey deserves a little magic.
          </p>
          <p className="mt-4 text-sm leading-relaxed text-ink-700">
            Hiring, sourcing and placements in one accountable workspace. Candidates control who sees them, recruiters work only on what they are assigned, and every sensitive action is recorded.
          </p>
          <dl className="mt-8 grid grid-cols-3 gap-6 border-t border-white/80 pt-6 text-sm">
            {[
              ["Role-based", "portals for 9 user types"],
              ["Audited", "access to candidate data"],
              ["Private", "candidate blocking built in"],
            ].map(([t, d]) => (
              <div key={t}>
                <dt className="font-semibold">{t}</dt>
                <dd className="mt-1 text-ink-600">{d}</dd>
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
