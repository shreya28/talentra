"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Brain, Eraser, Map as MapIcon, Minus, SendHorizontal, Sparkles, X } from "lucide-react";
import { ApiClientError, api } from "@/lib/api/client";
import { guideFor, KAIRI_MIDNIGHT, KAIRI_TAGLINE } from "@/lib/kairi/guide";
import { firstReaction, REACTION_EMOJI, readUserMood, replyMood, settles } from "@/lib/kairi/mood";
import { useTheme } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { Kairi, type KairiExpression } from "./kairi-character";
import { useKairi } from "./kairi-provider";

type Message = { id: string; role: "user" | "assistant"; content: string; at: number; expression?: KairiExpression; notice?: boolean };
type Mode = "companion" | "expert";

const CHAT_KEY = "kairi:chat:v1";
const MODE_KEY = "kairi:mode:v1";
const GREETED_KEY = "kairi:greeted:v1";
/** Kairi dozes off when nobody has touched the page for this long, and wakes up the moment you do. */
const NAP_AFTER_MS = 90_000;
/** The opening greeting, word for word. */
const GREETING = [
  "Heyyy! I'm Kairi! 🌷",
  "Your little career companion, professional cheerleader and occasional reminder that you've got this.",
  "What shall we work on today?",
];
/** First-time prompts. "Explore my technical stack" switches to Expert mode, which knows how Talentra is built. */
const OPENERS: { text: string; expert?: boolean }[] = [
  { text: "Help me with my career." },
  { text: "Review my resume." },
  { text: "Explain this feature." },
  { text: "Help me prepare for interviews." },
  { text: "Explore my technical stack.", expert: true },
];
const EXPERT_STARTERS = [
  "Explain the architecture of this platform",
  "How does the backend communicate with the frontend?",
  "How is authentication implemented?",
  "What happens when I upload a resume?",
];

function load<T>(key: string, fallback: T): T {
  try {
    const raw = sessionStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

const uid = () => Math.random().toString(36).slice(2, 10);
const time = (at: number) => new Date(at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });

export type AskKairi = (question?: string) => void;

const fromStorage = <T,>(key: string, fallback: T): T => (typeof window === "undefined" ? fallback : load(key, fallback));

export function KairiCompanion({ firstName, register, hidden }: { firstName: string; register: (ask: AskKairi) => void; hidden: boolean }) {
  const pathname = usePathname();
  const guide = guideFor(pathname);
  const night = useTheme() === "midnight";
  const { startTour, celebrate } = useKairi();
  const [open, setOpen] = useState(false);
  // This tab's conversation (sessionStorage). Only shown once the panel opens, so server and browser markup match.
  const [mode, setMode] = useState<Mode>(() => fromStorage<Mode>(MODE_KEY, "companion"));
  const [messages, setMessages] = useState<Message[]>(() => fromStorage<Message[]>(CHAT_KEY, []));
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [expression, setExpression] = useState<KairiExpression>("happy");
  const [bubble, setBubble] = useState<string | null>(null);
  // A greeting arrived that you haven't opened yet: a gentle dot on the floating Kairi.
  const [unseen, setUnseen] = useState(false);
  // Kairi's little hop between your click and the chat opening.
  const [opening, setOpening] = useState(false);
  const [napping, setNapping] = useState(false);
  const settleTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_KEY, JSON.stringify(messages.slice(-40)));
      sessionStorage.setItem(MODE_KEY, JSON.stringify(mode));
    } catch {
      /* storage full or blocked: the chat still works for this page view */
    }
  }, [messages, mode]);

  // A short, page-aware hello the first time each page is opened in this session. Never while chatting.
  useEffect(() => {
    if (open || hidden) return;
    const greeted = load<string[]>(GREETED_KEY, []);
    if (greeted.includes(pathname)) return;
    sessionStorage.setItem(GREETED_KEY, JSON.stringify([...greeted, pathname].slice(-50)));
    const show = setTimeout(() => {
      setExpression(guide.expression);
      // Midnight Serenity greets the dashboard more softly; page greetings stay page-specific.
      const night = document.documentElement.dataset.theme === "midnight";
      setBubble(pathname === "/app" ? `Hey ${firstName}! ${night ? KAIRI_MIDNIGHT.hello : guide.greeting}` : guide.greeting);
      setUnseen(true);
    }, 600);
    const hide = setTimeout(() => setBubble(null), 7000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [pathname, open, hidden, guide, firstName]);

  // Idle life: after a long quiet spell the floating Kairi naps (sleepy face, slow breathing, little Zs).
  useEffect(() => {
    let timer = setTimeout(() => setNapping(true), NAP_AFTER_MS);
    let last = 0;
    function wake() {
      const now = Date.now();
      if (now - last < 1000) return; // cheap: at most once a second
      last = now;
      setNapping(false);
      clearTimeout(timer);
      timer = setTimeout(() => setNapping(true), NAP_AFTER_MS);
    }
    const events = ["pointermove", "pointerdown", "keydown", "scroll", "touchstart"] as const;
    for (const e of events) window.addEventListener(e, wake, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, wake);
    };
  }, []);

  useEffect(() => () => clearTimeout(settleTimer.current), []);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, sending]);

  useEffect(() => {
    if (!open) return;
    const t = setTimeout(() => inputRef.current?.focus(), 50);
    return () => clearTimeout(t);
  }, [open]);

  const openPanel = useCallback(() => {
    setBubble(null);
    setUnseen(false);
    setOpen(true);
  }, []);

  // A click on the floating Kairi: a quick happy hop, then the chat grows out of the bubble.
  const openWithHello = useCallback(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return openPanel();
    setOpening(true);
    setTimeout(() => {
      setOpening(false);
      openPanel();
    }, 260);
  }, [openPanel]);

  /** Show a mood now; big moments (a party, a giggle) relax back to a smile after a while. */
  const showMood = useCallback((e: KairiExpression) => {
    clearTimeout(settleTimer.current);
    setExpression(e);
    if (settles(e)) settleTimer.current = setTimeout(() => setExpression("happy"), 9000);
  }, []);

  const send = useCallback(
    async (text: string, asMode: Mode = mode) => {
      const content = text.trim();
      if (!content || sending) return;
      const userMsg: Message = { id: uid(), role: "user", content, at: Date.now() };
      const history = [...messages.filter((m) => !m.notice), userMsg];
      setMessages((m) => [...m, userMsg]);
      setDraft("");
      setSending(true);
      // Kairi reacts to what you said first (a comforting look, a gasp at good news), then thinks.
      const userMood = readUserMood(content);
      const first = firstReaction(userMood);
      clearTimeout(settleTimer.current);
      setExpression(first ?? "thinking");
      if (first) settleTimer.current = setTimeout(() => setExpression("thinking"), 900);
      try {
        const out = await api<{ reply: string; expression: KairiExpression }>("/api/v1/kairi/chat", {
          method: "POST",
          body: {
            messages: history.slice(-12).map(({ role, content }) => ({ role, content })),
            path: pathname,
            pageTitle: document.title.slice(0, 120),
            mode: asMode,
          },
        });
        const mood = replyMood(userMood, out.expression);
        setMessages((m) => [...m, { id: uid(), role: "assistant", content: out.reply, at: Date.now(), expression: mood.expression }]);
        showMood(mood.expression);
        if (mood.celebrate) celebrate();
      } catch (e) {
        const reason = e instanceof ApiClientError ? (e.details as { reason?: string } | undefined)?.reason : undefined;
        const text =
          reason === "ai_not_configured"
            ? "My AI brain isn't connected yet, so I can't answer properly right now. An administrator can connect a provider under AI operations. Until then, the tour still works!"
            : reason === "ai_budget"
              ? "We've chatted a lot today and hit the daily AI limit. It resets at midnight UTC. I'll be right here!"
              : e instanceof ApiClientError && e.status === 401
                ? "Your session has ended. Sign in again and I'm all yours."
                : "Oops, something went wrong on my side and I couldn't answer. Mind trying again in a moment?";
        setMessages((m) => [...m, { id: uid(), role: "assistant", content: text, at: Date.now(), expression: "empathetic", notice: true }]);
        showMood("empathetic");
      } finally {
        setSending(false);
      }
    },
    [messages, mode, pathname, sending, celebrate, showMood],
  );

  function opener(o: (typeof OPENERS)[number]) {
    if (o.expert && mode !== "expert") setMode("expert");
    void send(o.text, o.expert ? "expert" : mode);
  }

  // "Ask Kairi" buttons elsewhere in the app call this from their click handlers.
  useEffect(() => {
    register((question) => {
      openPanel();
      if (question) void send(question);
    });
  }, [register, openPanel, send]);

  function clear() {
    setMessages([]);
    showMood("happy");
  }

  // During the tour the floating button stays (the tour points at it); the panel and greeting step aside.
  const showPanel = open && !hidden;
  const suggestions = mode === "expert" ? EXPERT_STARTERS : guide.suggestions;
  const empty = messages.length === 0;
  const floatingMood: KairiExpression = showPanel ? expression : opening ? "excited" : napping && !bubble ? "sleepy" : guide.expression;

  return (
    <>
      {/* Floating Kairi: a soft pastel orb that floats, glows and says hello on hover */}
      <div className="fixed bottom-4 right-4 z-40 flex items-end gap-2 sm:bottom-6 sm:right-6">
        {bubble && !open && !hidden && (
          <button
            onClick={openWithHello}
            className="kairi-bubble relative mb-10 hidden max-w-60 rounded-2xl rounded-br-sm border border-glass bg-surface/95 px-3.5 py-2.5 text-left text-sm font-medium text-fg shadow-lg ring-1 ring-brand-100 sm:block"
          >
            {bubble}
            <span className="absolute -right-1.5 bottom-2 size-3 rotate-45 border-r border-t border-glass bg-surface" aria-hidden />
          </button>
        )}
        <div className="group relative">
          {/* hover hello (hidden while the greeting bubble or the chat is showing) */}
          {!bubble && !showPanel && !opening && (
            <span
              role="tooltip"
              id="kairi-hover-hello"
              className="pointer-events-none absolute bottom-full right-0 mb-2 hidden translate-y-1 whitespace-nowrap rounded-full bg-surface px-3.5 py-1.5 text-sm font-semibold text-fg opacity-0 shadow-md ring-1 ring-brand-100 transition duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:translate-y-0 group-focus-within:opacity-100 sm:block"
            >
              Hey! Need me? 🌸
            </span>
          )}
          <button
            data-tour="kairi"
            onClick={() => (showPanel ? setOpen(false) : openWithHello())}
            aria-label={showPanel ? "Minimise Kairi" : unseen ? "Chat with Kairi (new message)" : "Chat with Kairi"}
            aria-describedby={!bubble && !showPanel ? "kairi-hover-hello" : undefined}
            aria-expanded={showPanel}
            className={cn(
              "relative grid size-[72px] place-items-center rounded-full transition-transform duration-300 ease-out hover:-translate-y-1 focus-visible:-translate-y-1",
              opening && "kairi-enter",
            )}
          >
            {/* the orb: a glow that breathes, then a glassy pastel disc */}
            <span className="kairi-orb-halo absolute -inset-2 rounded-full bg-[radial-gradient(circle,var(--color-brand-200),transparent_70%)] opacity-60 midnight:bg-[radial-gradient(circle,rgb(185_167_245/0.35),transparent_70%)]" aria-hidden />
            <span
              className="absolute inset-0 rounded-full bg-gradient-to-br from-surface via-brand-50 to-blush/40 shadow-[0_10px_24px_-8px_rgb(110_85_203/0.45)] ring-1 ring-brand-100 transition-shadow duration-300 group-hover:shadow-[0_16px_32px_-10px_rgb(110_85_203/0.55)] classic:to-brand-100 midnight:from-[#2c2a45] midnight:via-[#25233a] midnight:to-[#1d1b2e] midnight:ring-glass"
              aria-hidden
            />
            <span className="absolute inset-x-4 top-1.5 h-3 rounded-full bg-white/60 blur-[2px] midnight:bg-white/10" aria-hidden />
            <Kairi
              expression={floatingMood}
              size={60}
              followPointer={!showPanel && !napping}
              waving={!!bubble && !hidden}
              className="relative"
            />
            {unseen && !showPanel && (
              <span className="absolute right-0.5 top-0.5 grid size-3.5 place-items-center" aria-hidden>
                <span className="kairi-ping absolute inset-0 rounded-full bg-blush" />
                <span className="relative size-3 rounded-full border-2 border-surface bg-blush" />
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Chat panel */}
      {showPanel && (
        <section
          role="dialog"
          aria-label="Kairi, your career companion"
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          className="kairi-panel-in fixed inset-x-2 bottom-2 top-16 z-50 flex flex-col overflow-hidden rounded-2xl border border-glass bg-warm-white/95 shadow-lg ring-1 ring-brand-100 backdrop-blur-xl sm:inset-auto sm:bottom-28 sm:right-6 sm:top-[max(0.75rem,calc(100dvh-7rem-680px))] sm:w-[440px]"
        >
          <header className="pastel-wash relative flex shrink-0 items-center gap-3 px-4 py-3 [@media(max-height:640px)]:py-1.5">
            <Kairi expression={sending ? "thinking" : expression} size={52} waving={empty && !sending} className="[@media(max-height:640px)]:size-10" />
            <div className="min-w-0 flex-1">
              <p className="font-display text-lg font-extrabold leading-tight text-fg">Kairi</p>
              <p className="truncate text-[13px] text-ink-600">{sending ? "Thinking…" : KAIRI_TAGLINE}</p>
            </div>
            <div className="flex items-center gap-0.5">
              <IconButton label="Take a tour with Kairi" onClick={() => { setOpen(false); startTour(); }}><MapIcon /></IconButton>
              <IconButton label="Clear conversation" onClick={clear} disabled={messages.length === 0}><Eraser /></IconButton>
              <IconButton label="Minimise" onClick={() => setOpen(false)} className="hidden sm:grid"><Minus /></IconButton>
              <IconButton label="Close" onClick={() => setOpen(false)} className="sm:hidden"><X /></IconButton>
            </div>
          </header>

          <div className="flex shrink-0 gap-1 border-b border-brand-100/70 bg-surface/60 p-1.5" role="radiogroup" aria-label="Kairi mode">
            {(
              [
                ["companion", "Companion", Sparkles, "Career help and page guidance"],
                ["expert", "Expert", Brain, "Technical answers about how Talentra is built"],
              ] as const
            ).map(([value, label, Icon, title]) => (
              <button
                key={value}
                role="radio"
                aria-checked={mode === value}
                title={title}
                onClick={() => setMode(value)}
                className={cn(
                  "flex flex-1 items-center justify-center gap-1.5 rounded-md py-2 text-sm font-semibold transition-colors",
                  mode === value ? "bg-surface text-brand-700 shadow-xs ring-1 ring-brand-100" : "text-fg-muted hover:text-fg",
                )}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </div>

          <div ref={listRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4" aria-live="polite">
            {empty && (
              <div className="kairi-msg-in">
                <div className="flex items-end gap-2">
                  <Kairi expression={mode === "expert" ? "explaining" : "happy"} size={84} floating={false} className="-mb-1 -ml-1" />
                  <div className="relative min-w-0 flex-1 rounded-2xl rounded-bl-sm bg-surface/90 p-4 text-[15px] leading-relaxed text-ink-700 shadow-xs ring-1 ring-brand-100">
                    <p className="font-display text-[17px] font-extrabold text-fg">{GREETING[0]}</p>
                    <p className="mt-1">{GREETING[1]}</p>
                    <p className="mt-1 font-semibold text-fg">{GREETING[2]}</p>
                    {night && <p className="mt-1.5 text-[13px] text-fg-muted">{KAIRI_MIDNIGHT.clarity} 🌙</p>}
                  </div>
                </div>
                {mode === "expert" ? (
                  <p className="mt-3 rounded-xl bg-brand-50/70 px-3.5 py-2.5 text-sm leading-relaxed text-ink-700 ring-1 ring-brand-100">
                    <span className="font-semibold text-fg">Expert mode, {firstName}.</span> Ask me how Talentra is built, from the database to the AI, and
                    I&apos;ll explain it simply first, then technically.
                  </p>
                ) : (
                  <ul className="mt-3 flex flex-wrap gap-1.5" aria-label="Things to ask Kairi">
                    {OPENERS.map((o, i) => (
                      <li key={o.text} className="kairi-msg-in" style={{ animationDelay: `${120 + i * 60}ms` }}>
                        <button
                          onClick={() => opener(o)}
                          className="rounded-full border border-brand-100 bg-surface px-3.5 py-2 text-sm font-semibold text-brand-700 shadow-xs transition hover:-translate-y-0.5 hover:bg-brand-50 hover:shadow-sm"
                        >
                          {o.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {messages.map((m) => (
              <MessageRow key={m.id} m={m} />
            ))}
            {sending && (
              <div className="kairi-msg-in flex items-end gap-2">
                <Kairi expression="thinking" size={32} floating={false} />
                <span className="kairi-typing flex gap-1 rounded-2xl rounded-bl-sm bg-surface px-3.5 py-3 shadow-xs ring-1 ring-brand-100" role="status" aria-label="Kairi is typing">
                  <span className="size-1.5 rounded-full bg-brand-400" />
                  <span className="size-1.5 rounded-full bg-blush" />
                  <span className="size-1.5 rounded-full bg-sprout" />
                </span>
              </div>
            )}
          </div>

          {suggestions.length > 0 && !sending && (!empty || mode === "expert") && (
            <div className="flex shrink-0 gap-1.5 overflow-x-auto px-4 pb-2 pt-1 [scrollbar-width:none]">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="shrink-0 whitespace-nowrap rounded-full border border-brand-100 bg-surface px-3.5 py-2 text-sm font-medium text-brand-700 transition-colors hover:bg-brand-50"
                >
                  {s}
                </button>
              ))}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
            className="shrink-0 border-t border-brand-100/70 bg-surface/80 p-3"
          >
            <div className="flex items-end gap-2 rounded-2xl bg-surface p-1.5 pl-2 shadow-xs ring-1 ring-ink-200 transition-shadow focus-within:shadow-sm focus-within:ring-2 focus-within:ring-brand-300">
              <label htmlFor="kairi-input" className="sr-only">Message Kairi</label>
              <textarea
                id="kairi-input"
                ref={inputRef}
                rows={1}
                value={draft}
                maxLength={2000}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                placeholder={mode === "expert" ? "Ask how something works…" : "Ask Kairi anything…"}
                className="max-h-28 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[15px] text-fg outline-none placeholder:text-fg-subtle"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                aria-label="Send"
                className="grid size-9 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand-500 to-rose text-on-accent shadow-sm transition hover:scale-105 active:scale-95 disabled:scale-100 disabled:opacity-40"
              >
                <SendHorizontal className="size-4" />
              </button>
            </div>
            <p className="mt-1.5 px-1 text-xs leading-snug text-fg-subtle">
              <span className="[@media(max-height:640px)]:hidden">Kairi uses an external AI model and can make mistakes. Please don&apos;t share contact details or ID numbers.</span>
              <span className="hidden [@media(max-height:640px)]:inline">AI can make mistakes. Don&apos;t share contact or ID details.</span>
            </p>
          </form>
        </section>
      )}
    </>
  );
}

function IconButton({ label, className, children, ...props }: React.ComponentProps<"button"> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      className={cn("grid size-8 place-items-center rounded-md text-ink-600 transition-colors hover:bg-surface/70 hover:text-fg disabled:opacity-40 [&_svg]:size-4", className)}
      {...props}
    >
      {children}
    </button>
  );
}

function MessageRow({ m }: { m: Message }) {
  if (m.role === "user") {
    return (
      <div className="kairi-msg-in flex flex-col items-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-gradient-to-br from-brand-500 to-brand-600 px-4 py-2.5 text-[15px] leading-relaxed text-on-accent shadow-sm">
          {m.content}
        </div>
        <time className="mt-0.5 text-[11px] text-fg-subtle">{time(m.at)}</time>
      </div>
    );
  }
  const reaction = m.notice ? undefined : REACTION_EMOJI[m.expression ?? "happy"];
  return (
    <div className="kairi-msg-in flex items-end gap-2">
      <Kairi expression={m.expression ?? "happy"} size={32} floating={false} />
      <div className="min-w-0 max-w-[85%]">
        <div
          className={cn(
            "relative rounded-2xl rounded-bl-sm px-4 py-2.5 text-[15px] leading-relaxed shadow-xs ring-1",
            m.notice ? "bg-peach/40 text-ink-700 ring-peach" : "bg-surface text-ink-700 ring-brand-100",
          )}
        >
          <RichText text={m.content} />
          {reaction && (
            <span className="absolute -right-2 -top-2 grid size-6 place-items-center rounded-full bg-surface text-[13px] shadow-sm ring-1 ring-brand-100" aria-hidden>
              {reaction}
            </span>
          )}
        </div>
        <time className="mt-0.5 block text-[11px] text-fg-subtle">{time(m.at)}</time>
      </div>
    </div>
  );
}

/** Tiny, safe markdown: paragraphs, bullet and numbered lists, **bold**. No HTML is ever injected. */
function RichText({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} className={cn("my-1 space-y-0.5 pl-4", list.ordered ? "list-decimal" : "list-disc marker:text-brand-400")}>
        {list.items.map((it, i) => <li key={i}>{inline(it)}</li>)}
      </Tag>,
    );
    list = null;
  };
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (!list || list.ordered !== ordered) {
        flush();
        list = { ordered, items: [] };
      }
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    flush();
    if (line) blocks.push(<p key={blocks.length} className="[&+p]:mt-1.5">{inline(line)}</p>);
  }
  flush();
  return <>{blocks}</>;
}

function inline(s: string): React.ReactNode[] {
  return s.split(/(\*\*[^*]+\*\*)/g).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <strong key={i} className="font-semibold text-fg">{part.slice(2, -2)}</strong> : part,
  );
}
