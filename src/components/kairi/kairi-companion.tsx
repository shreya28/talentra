"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { Brain, Eraser, Map as MapIcon, Minus, SendHorizontal, Sparkles, X } from "lucide-react";
import { ApiClientError, api } from "@/lib/api/client";
import { guideFor, KAIRI_MIDNIGHT, KAIRI_TAGLINE } from "@/lib/kairi/guide";
import { useTheme } from "@/components/theme-toggle";
import { cn } from "@/lib/utils";
import { Kairi, type KairiExpression } from "./kairi-character";
import { useKairi } from "./kairi-provider";

type Message = { id: string; role: "user" | "assistant"; content: string; at: number; expression?: KairiExpression; notice?: boolean };
type Mode = "companion" | "expert";

const CHAT_KEY = "kairi:chat:v1";
const MODE_KEY = "kairi:mode:v1";
const GREETED_KEY = "kairi:greeted:v1";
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
    }, 600);
    const hide = setTimeout(() => setBubble(null), 7000);
    return () => {
      clearTimeout(show);
      clearTimeout(hide);
    };
  }, [pathname, open, hidden, guide, firstName]);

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
    setOpen(true);
  }, []);

  const send = useCallback(
    async (text: string) => {
      const content = text.trim();
      if (!content || sending) return;
      const userMsg: Message = { id: uid(), role: "user", content, at: Date.now() };
      const history = [...messages.filter((m) => !m.notice), userMsg];
      setMessages((m) => [...m, userMsg]);
      setDraft("");
      setSending(true);
      setExpression("thinking");
      try {
        const out = await api<{ reply: string; expression: KairiExpression }>("/api/v1/kairi/chat", {
          method: "POST",
          body: {
            messages: history.slice(-12).map(({ role, content }) => ({ role, content })),
            path: pathname,
            pageTitle: document.title.slice(0, 120),
            mode,
          },
        });
        setMessages((m) => [...m, { id: uid(), role: "assistant", content: out.reply, at: Date.now(), expression: out.expression }]);
        setExpression(out.expression);
        if (out.expression === "celebrating") celebrate();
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
        setExpression("empathetic");
      } finally {
        setSending(false);
      }
    },
    [messages, mode, pathname, sending, celebrate],
  );

  // "Ask Kairi" buttons elsewhere in the app call this from their click handlers.
  useEffect(() => {
    register((question) => {
      openPanel();
      if (question) void send(question);
    });
  }, [register, openPanel, send]);

  function clear() {
    setMessages([]);
    setExpression("happy");
  }

  // During the tour the floating button stays (the tour points at it); the panel and greeting step aside.
  const showPanel = open && !hidden;
  const suggestions = mode === "expert" ? EXPERT_STARTERS : guide.suggestions;

  return (
    <>
      {/* Floating Kairi */}
      <div className="fixed bottom-4 right-4 z-40 flex items-end gap-2 sm:bottom-6 sm:right-6">
        {bubble && !open && !hidden && (
          <button
            onClick={openPanel}
            className="kairi-bubble relative mb-10 hidden max-w-60 rounded-xl rounded-br-sm border border-glass bg-surface/95 px-3.5 py-2.5 text-left text-[13px] font-medium text-fg shadow-lg ring-1 ring-brand-100 sm:block"
          >
            {bubble}
            <span className="absolute -right-1.5 bottom-2 size-3 rotate-45 border-r border-t border-glass bg-surface" aria-hidden />
          </button>
        )}
        <button
          data-tour="kairi"
          onClick={() => (showPanel ? setOpen(false) : openPanel())}
          aria-label={showPanel ? "Minimise Kairi" : "Chat with Kairi"}
          aria-expanded={showPanel}
          className="group relative grid size-[68px] place-items-center rounded-full bg-gradient-to-br from-surface to-brand-50 shadow-glow ring-1 ring-brand-100 transition-transform duration-200 hover:scale-105 focus-visible:scale-105"
        >
          <Kairi expression={showPanel ? expression : guide.expression} size={58} followPointer={!showPanel} waving={!!bubble && !hidden} />
          <span className="absolute -right-0.5 -top-0.5 size-3.5 rounded-full border-2 border-glass bg-mint" aria-hidden />
        </button>
      </div>

      {/* Chat panel */}
      {showPanel && (
        <section
          role="dialog"
          aria-label="Kairi, your career companion"
          onKeyDown={(e) => e.key === "Escape" && setOpen(false)}
          className="fixed inset-x-2 bottom-2 top-16 z-50 flex flex-col overflow-hidden rounded-xl border border-glass bg-warm-white/95 shadow-lg ring-1 ring-brand-100 backdrop-blur-xl animate-pop sm:inset-auto sm:bottom-28 sm:right-6 sm:h-[min(620px,calc(100dvh-9rem))] sm:w-[400px]"
        >
          <header className="pastel-wash relative flex items-center gap-3 px-4 py-3">
            <Kairi expression={sending ? "thinking" : expression} size={52} />
            <div className="min-w-0 flex-1">
              <p className="font-display text-[17px] font-extrabold leading-tight text-fg">Kairi</p>
              <p className="truncate text-xs text-ink-600">{sending ? "Thinking…" : KAIRI_TAGLINE}</p>
            </div>
            <div className="flex items-center gap-0.5">
              <IconButton label="Take a tour with Kairi" onClick={() => { setOpen(false); startTour(); }}><MapIcon /></IconButton>
              <IconButton label="Clear conversation" onClick={clear} disabled={messages.length === 0}><Eraser /></IconButton>
              <IconButton label="Minimise" onClick={() => setOpen(false)} className="hidden sm:grid"><Minus /></IconButton>
              <IconButton label="Close" onClick={() => setOpen(false)} className="sm:hidden"><X /></IconButton>
            </div>
          </header>

          <div className="flex gap-1 border-b border-brand-100/70 bg-surface/60 p-1.5" role="radiogroup" aria-label="Kairi mode">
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
                  "flex flex-1 items-center justify-center gap-1.5 rounded-md py-1.5 text-xs font-semibold transition-colors",
                  mode === value ? "bg-surface text-brand-700 shadow-xs ring-1 ring-brand-100" : "text-fg-muted hover:text-fg",
                )}
              >
                <Icon className="size-3.5" /> {label}
              </button>
            ))}
          </div>

          <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
            {messages.length === 0 && (
              <div className="rounded-lg bg-surface/80 p-3.5 text-[13px] leading-relaxed text-ink-700 shadow-xs ring-1 ring-brand-100">
                <p className="font-semibold text-fg">Hey {firstName}! I&apos;m Kairi. {night ? "🌙" : "🌸"}</p>
                <p className="mt-1">
                  {mode === "expert"
                    ? "Expert mode: ask me how Talentra is built, from the database to the AI, and I'll explain it simply first, then technically."
                    : `${night ? `${KAIRI_MIDNIGHT.clarity} ` : ""}Ask me about careers, resumes, interviews or anything on ${guide.name === "this page" ? "this page" : `the ${guide.name} page`}. I'm here to make the journey a little easier (and more fun).`}
                </p>
              </div>
            )}
            {messages.map((m) => (
              <MessageRow key={m.id} m={m} />
            ))}
            {sending && (
              <div className="flex items-center gap-2">
                <Kairi expression="thinking" size={28} floating={false} />
                <span className="kairi-typing flex gap-1 rounded-xl rounded-bl-sm bg-surface px-3 py-2.5 shadow-xs ring-1 ring-brand-100" aria-label="Kairi is typing">
                  <span className="size-1.5 rounded-full bg-brand-400" />
                  <span className="size-1.5 rounded-full bg-blush" />
                  <span className="size-1.5 rounded-full bg-sprout" />
                </span>
              </div>
            )}
          </div>

          {suggestions.length > 0 && !sending && (
            <div className="flex gap-1.5 overflow-x-auto px-4 pb-2 [scrollbar-width:none]">
              {suggestions.map((s) => (
                <button
                  key={s}
                  onClick={() => void send(s)}
                  className="shrink-0 rounded-full border border-brand-100 bg-surface px-3 py-1.5 text-xs font-medium text-brand-700 transition-colors hover:bg-brand-50"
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
            className="border-t border-brand-100/70 bg-surface/80 p-3"
          >
            <div className="flex items-end gap-2 rounded-lg bg-surface p-1.5 shadow-xs ring-1 ring-ink-200 focus-within:ring-2 focus-within:ring-brand-300">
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
                className="max-h-28 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm text-fg outline-none placeholder:text-fg-subtle"
              />
              <button
                type="submit"
                disabled={!draft.trim() || sending}
                aria-label="Send"
                className="grid size-9 shrink-0 place-items-center rounded-md bg-gradient-to-br from-brand-500 to-rose text-on-accent shadow-sm transition-opacity disabled:opacity-40"
              >
                <SendHorizontal className="size-4" />
              </button>
            </div>
            <p className="mt-1.5 px-1 text-[11px] leading-snug text-fg-subtle">
              Kairi uses an external AI model and can make mistakes. Please don&apos;t share contact details or ID numbers.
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
      <div className="flex flex-col items-end">
        <div className="max-w-[85%] whitespace-pre-wrap rounded-xl rounded-br-sm bg-gradient-to-br from-brand-500 to-brand-600 px-3.5 py-2 text-[13px] leading-relaxed text-on-accent shadow-sm">
          {m.content}
        </div>
        <time className="mt-0.5 text-[10px] text-fg-subtle">{time(m.at)}</time>
      </div>
    );
  }
  return (
    <div className="flex items-end gap-2">
      <Kairi expression={m.expression ?? "happy"} size={28} floating={false} />
      <div className="min-w-0 max-w-[85%]">
        <div
          className={cn(
            "rounded-xl rounded-bl-sm px-3.5 py-2 text-[13px] leading-relaxed shadow-xs ring-1",
            m.notice ? "bg-peach/40 text-ink-700 ring-peach" : "bg-surface text-ink-700 ring-brand-100",
          )}
        >
          <RichText text={m.content} />
        </div>
        <time className="mt-0.5 block text-[10px] text-fg-subtle">{time(m.at)}</time>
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
