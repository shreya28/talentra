import Link from "next/link";
import {
  BriefcaseBusiness, FileSearch, KanbanSquare, MessageCircleHeart, Scale, Search, ShieldCheck, UserRoundSearch,
} from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { Kairi, type KairiExpression } from "@/components/kairi/kairi-character";
import { Reveal } from "@/components/kairi/reveal";
import { Button } from "@/components/ui/button";
import { ThemeToggle } from "@/components/theme-toggle";
import { KAIRI_TAGLINE } from "@/lib/kairi/guide";
import { KairiSignOff } from "@/components/kairi/kairi-sign-off";

// Only what Talentra really does today.
const CANDIDATE = [
  { icon: MessageCircleHeart, tint: "from-pink/70", title: "Career guidance with Kairi", body: "Ask Kairi about career choices, resumes, interviews or any page. A real AI conversation, with the face to match." },
  { icon: FileSearch, tint: "from-brand-100", title: "Resume intelligence", body: "Upload a PDF or Word resume; Talentra reads it, finds the sections and skills, and adds them to your profile in one click." },
  { icon: Search, tint: "from-sky/80", title: "Job discovery", body: "Search and filter published roles, save the interesting ones and apply with the resume you choose." },
  { icon: KanbanSquare, tint: "from-mint/80", title: "Application tracking", body: "Every application with its status and full history, so you always know where things stand." },
  { icon: ShieldCheck, tint: "from-butter", title: "You control your data", body: "Choose who sees your profile and contact details, and block companies or people." },
  { icon: Scale, tint: "from-peach/80", title: "Fair, explained matching", body: "Match scores show their reasons and never use name, gender, age, religion or caste." },
];

const HIRING = [
  { icon: BriefcaseBusiness, title: "Jobs and applications", body: "Post roles with skills and screening questions, publish when ready, and receive applications." },
  { icon: KanbanSquare, title: "Hiring pipeline", body: "Move applicants from applied to joined on a board, with every change recorded." },
  { icon: UserRoundSearch, title: "Scoped recruiting", body: "Recruiters work only on assigned jobs; consultants see only roles opened to them." },
];

const MOODS: { e: KairiExpression; label: string }[] = [
  { e: "happy", label: "Happy" },
  { e: "excited", label: "Excited" },
  { e: "thinking", label: "Thinking" },
  { e: "curious", label: "Curious" },
  { e: "explaining", label: "Explaining" },
  { e: "empathetic", label: "Empathetic" },
  { e: "celebrating", label: "Celebrating" },
  { e: "surprised", label: "Surprised" },
  { e: "laughing", label: "Laughing" },
  { e: "sleepy", label: "Sleepy" },
];

export default function Home() {
  return (
    <div className="min-h-dvh overflow-x-hidden">
      <header className="sticky top-0 z-30 border-b border-glass/60 bg-warm-white/70 backdrop-blur-xl">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Logo />
          <nav className="flex items-center gap-2">
            <ThemeToggle compact />
            <Button variant="ghost" asChild><Link href="/sign-in">Sign in</Link></Button>
            <Button asChild><Link href="/register">Create account</Link></Button>
          </nav>
        </div>
      </header>

      <main>
        <section className="relative">
          <span aria-hidden className="animate-drift pointer-events-none absolute -left-24 top-10 size-72 rounded-full bg-pink/60 blur-3xl" />
          <span aria-hidden className="animate-drift pointer-events-none absolute right-0 top-40 size-80 rounded-full bg-sky/70 blur-3xl [animation-delay:-5s]" />
          <span aria-hidden className="animate-drift pointer-events-none absolute bottom-0 left-1/3 size-72 rounded-full bg-mint/60 blur-3xl [animation-delay:-9s]" />
          <div className="relative mx-auto grid max-w-6xl items-center gap-10 px-6 pb-20 pt-14 sm:pt-20 lg:grid-cols-[1.1fr_0.9fr]">
            <div className="animate-rise">
              <p className="inline-flex items-center gap-2 rounded-full border border-glass bg-surface/70 px-3 py-1 text-[13px] font-semibold text-brand-700 shadow-xs">
                <span className="size-2 rounded-full bg-sprout" /> Meet Kairi · {KAIRI_TAGLINE}
              </p>
              <h1 className="mt-5 font-display text-[44px] font-extrabold leading-[1.05] tracking-tight text-fg sm:text-6xl">
                Your career journey deserves a{" "}
                <span className="relative whitespace-nowrap bg-gradient-to-r from-brand-600 via-berry to-apricot bg-clip-text text-transparent">little magic.</span>
              </h1>
              <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-700">
                Discover opportunities, manage applications and take control of your future. Kairi is here to make the journey a little easier
                (and considerably more fun). For hiring teams, Talentra keeps jobs, pipelines and candidate privacy in one accountable place.
              </p>
              <div className="mt-8 flex flex-wrap gap-3">
                <Button size="lg" variant="accent" asChild><Link href="/register">Let&apos;s get started ✨</Link></Button>
                <Button size="lg" variant="secondary" asChild><Link href="#meet-kairi">Meet Kairi!</Link></Button>
              </div>
            </div>
            <div className="relative mx-auto flex flex-col items-center">
              <div className="kairi-bubble relative mb-4 max-w-xs rounded-xl border border-glass bg-surface/90 px-5 py-3.5 text-center text-[15px] font-medium text-fg shadow-lg">
                Hey superstar! I&apos;m Kairi. Ready to make some career magic?
                <span aria-hidden className="absolute -bottom-1.5 left-1/2 size-3 -translate-x-1/2 rotate-45 border-b border-r border-glass bg-surface" />
              </div>
              <div className="pastel-wash grid size-[300px] place-items-center rounded-full border-4 border-glass shadow-glow sm:size-[340px]">
                <Kairi expression="happy" size={250} waving followPointer label="Kairi, Talentra's companion, waving" />
              </div>
            </div>
          </div>
        </section>

        <section aria-labelledby="what-kairi" className="mx-auto max-w-6xl px-6 py-16">
          <Reveal>
            <p className="font-hand text-2xl text-brand-700">for people building their careers</p>
            <h2 id="what-kairi" className="font-display text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">What you can do with Talentra</h2>
          </Reveal>
          <ul className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {CANDIDATE.map(({ icon: Icon, tint, title, body }, i) => (
              <li key={title}>
                <Reveal delay={i * 70} className="h-full">
                  <div className={`h-full rounded-xl border border-glass bg-gradient-to-br ${tint} to-surface p-6 shadow-sm ring-1 ring-ink-150/70 transition-transform duration-300 hover:-translate-y-1 hover:shadow-md`}>
                    <span className="grid size-11 place-items-center rounded-xl bg-surface text-brand-700 shadow-xs"><Icon className="size-5" aria-hidden /></span>
                    <h3 className="mt-4 font-display text-lg font-bold text-fg">{title}</h3>
                    <p className="mt-1.5 text-[14px] leading-relaxed text-ink-700">{body}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>

        <section id="meet-kairi" aria-labelledby="meet" className="scroll-mt-20 px-3">
          <div className="pastel-wash mx-auto max-w-6xl rounded-xl border border-glass px-6 py-14 shadow-sm sm:px-12">
            <Reveal className="text-center">
              <h2 id="meet" className="font-display text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">Meet Kairi 🌸</h2>
              <p className="mx-auto mt-3 max-w-2xl text-[15px] leading-relaxed text-ink-700">
                Cheerful, curious and a little mischievous, with a real AI behind the smile. Kairi reacts as you go: a wave when you arrive,
                a thinking face while working out an answer, and a proper celebration when something goes right.
              </p>
            </Reveal>
            <ul className="mt-10 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
              {MOODS.map(({ e, label }, i) => (
                <li key={e}>
                  <Reveal delay={i * 60}>
                    <div className="flex flex-col items-center rounded-xl bg-surface/75 py-5 shadow-xs ring-1 ring-surface">
                      <Kairi expression={e} size={96} label={`Kairi, ${label.toLowerCase()}`} />
                      <span className="mt-2 text-[13px] font-semibold text-ink-700">{label}</span>
                    </div>
                  </Reveal>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section aria-labelledby="hiring" className="mx-auto max-w-6xl px-6 py-16">
          <Reveal>
            <p className="font-hand text-2xl text-brand-700">for hiring teams</p>
            <h2 id="hiring" className="font-display text-3xl font-extrabold tracking-tight text-fg sm:text-4xl">Hire with clarity, not chaos</h2>
          </Reveal>
          <ul className="mt-8 grid gap-5 md:grid-cols-3">
            {HIRING.map(({ icon: Icon, title, body }, i) => (
              <li key={title}>
                <Reveal delay={i * 80} className="h-full">
                  <div className="h-full rounded-xl border border-glass bg-surface/85 p-6 shadow-sm ring-1 ring-ink-150/70 transition-transform duration-300 hover:-translate-y-1">
                    <span className="grid size-11 place-items-center rounded-xl bg-brand-50 text-brand-700"><Icon className="size-5" aria-hidden /></span>
                    <h3 className="mt-4 font-display text-lg font-bold text-fg">{title}</h3>
                    <p className="mt-1.5 text-[14px] leading-relaxed text-ink-700">{body}</p>
                  </div>
                </Reveal>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-glass/70 bg-surface/50">
        <div className="mx-auto flex max-w-6xl flex-col items-center gap-3 px-6 py-10 text-center">
          <Kairi expression="celebrating" size={64} />
          <KairiSignOff className="font-hand text-2xl text-brand-700" />
          <p className="text-xs text-fg-subtle">© Talentra · [CONFIRM: legal entity]</p>
        </div>
      </footer>
    </div>
  );
}
