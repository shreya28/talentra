import type { Metadata } from "next";
import { Kairi } from "@/components/kairi/kairi-character";
import { ArchitectureExplorer } from "@/components/kairi/architecture-explorer";
import { Badge } from "@/components/ui/surface";
import { requireUser } from "@/lib/auth/session";
import { STACK } from "@/lib/kairi/stack";

export const metadata: Metadata = { title: "Behind the Magic" };

export default async function BehindTheMagicPage() {
  await requireUser(); // signed-in users only: this describes how the platform is built
  return (
    <div className="mx-auto max-w-7xl">
      <section className="pastel-wash relative mb-8 overflow-hidden rounded-xl border border-glass px-6 py-8 shadow-sm sm:px-10 sm:py-10">
        <div className="relative z-10 max-w-2xl">
          <p className="font-hand text-2xl text-brand-700">psst… want to see how it works?</p>
          <h1 className="mt-1 font-display text-4xl font-extrabold tracking-tight text-fg sm:text-5xl">Behind the Magic ⚙️</h1>
          <p className="mt-3 text-[15px] leading-relaxed text-ink-700">
            There&apos;s a lot happening behind this pretty interface. Click any box in the diagram, play a journey to watch a request travel,
            or ask Kairi to explain it simply or technically. Everything here is what Talentra really runs on.
          </p>
        </div>
        <div className="absolute -bottom-3 right-4 hidden sm:block lg:right-14">
          <Kairi expression="explaining" size={170} followPointer label="Kairi, explaining" />
        </div>
      </section>

      <h2 className="mb-3 font-display text-xl font-bold text-fg">How the pieces talk to each other</h2>
      <ArchitectureExplorer />

      <h2 className="mb-1 mt-10 font-display text-xl font-bold text-fg">The technology stack</h2>
      <p className="mb-5 text-sm text-fg-muted">Taken from the code itself. Anything marked &ldquo;Prepared, not live&rdquo; is written and configured but not switched on yet.</p>
      <div className="space-y-8">
        {STACK.map((group) => (
          <section key={group.id} aria-labelledby={`stack-${group.id}`}>
            <div className="mb-3 flex items-baseline gap-3">
              <h3 id={`stack-${group.id}`} className="font-display text-lg font-bold text-fg">{group.title}</h3>
              <p className="text-[13px] text-fg-muted">{group.blurb}</p>
            </div>
            <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {group.items.map((t) => (
                <li
                  key={t.name}
                  data-slot="card"
                  className={`group rounded-lg border border-glass bg-gradient-to-br ${group.tint} to-surface p-4 shadow-sm ring-1 ring-ink-150/70 transition-transform duration-200 hover:-translate-y-1 hover:shadow-md`}
                >
                  <div className="flex items-center gap-3">
                    <span
                      aria-hidden
                      className="grid size-10 shrink-0 place-items-center rounded-lg text-[12px] font-extrabold text-white shadow-sm"
                      style={{ background: t.colour }}
                    >
                      {t.mark}
                    </span>
                    <div className="min-w-0">
                      <p className="font-semibold text-fg">{t.name}</p>
                      {t.status === "prepared" ? <Badge tone="warning">Prepared, not live</Badge> : <Badge tone="success">In use</Badge>}
                    </div>
                  </div>
                  <p className="mt-3 text-[13px] leading-relaxed text-ink-700">{t.purpose}</p>
                  <dl className="mt-3 space-y-1.5 text-xs">
                    <div>
                      <dt className="inline font-semibold text-fg">Where: </dt>
                      <dd className="inline font-mono text-[11px] text-ink-600">{t.where}</dd>
                    </div>
                    <div>
                      <dt className="inline font-semibold text-fg">Talks to: </dt>
                      <dd className="inline text-ink-600">{t.talksTo}</dd>
                    </div>
                  </dl>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
