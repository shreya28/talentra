import Link from "next/link";
import { BriefcaseBusiness, KanbanSquare, ShieldCheck, UserRoundSearch } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Button } from "@/components/ui/button";

const FEATURES = [
  { icon: BriefcaseBusiness, title: "Jobs and applications", body: "Post roles with skills and screening questions, publish when ready, and let candidates apply with their chosen resume." },
  { icon: KanbanSquare, title: "Hiring pipeline", body: "Move applicants from applied to joined on a board, with every change recorded in a status history." },
  { icon: UserRoundSearch, title: "Scoped recruiting", body: "Recruiters work only on jobs assigned to them. Consultants see only roles opened to consultants." },
  { icon: ShieldCheck, title: "Candidate control", body: "Candidates set their visibility and can block companies or people from viewing their profile." },
];

export default function Home() {
  return (
    <div className="min-h-dvh bg-canvas">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button variant="ghost" asChild><Link href="/sign-in">Sign in</Link></Button>
          <Button asChild><Link href="/register">Create account</Link></Button>
        </nav>
      </header>

      <main>
        <section className="mx-auto max-w-6xl px-6 pb-16 pt-14 sm:pt-24">
          <p className="text-[13px] font-semibold uppercase tracking-wider text-brand-600">Recruitment and talent management</p>
          <h1 className="mt-3 max-w-3xl font-display text-4xl font-semibold tracking-tight text-fg sm:text-5xl">
            One workspace for candidates, employers, recruiters and placement teams.
          </h1>
          <p className="mt-5 max-w-2xl text-lg text-fg-muted">
            Talentra brings job posting, applications, the hiring pipeline and candidate privacy together, with access rules enforced on the server for every role.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button size="lg" asChild><Link href="/register">Get started</Link></Button>
            <Button size="lg" variant="secondary" asChild><Link href="/sign-in">I already have an account</Link></Button>
          </div>
        </section>

        <section aria-labelledby="features" className="border-t border-line bg-surface">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <h2 id="features" className="sr-only">What you can do</h2>
            <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
              {FEATURES.map(({ icon: Icon, title, body }) => (
                <li key={title} className="rounded-lg border border-line bg-canvas p-5">
                  <span className="grid size-9 place-items-center rounded-md bg-brand-50 text-brand-700"><Icon className="size-[18px]" aria-hidden /></span>
                  <h3 className="mt-4 font-semibold text-fg">{title}</h3>
                  <p className="mt-1.5 text-[13px] leading-relaxed text-fg-muted">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="mx-auto max-w-6xl px-6 py-8 text-xs text-fg-subtle">© Talentra · [CONFIRM: legal entity]</footer>
    </div>
  );
}
