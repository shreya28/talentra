"use client";

import { useEffect, useId, useRef } from "react";
import { cn } from "@/lib/utils";

export type KairiExpression =
  | "happy"
  | "excited"
  | "thinking"
  | "curious"
  | "explaining"
  | "empathetic"
  | "celebrating"
  | "surprised"
  | "laughing"
  | "sleepy";

type Props = {
  expression?: KairiExpression;
  /** Pixel size of the square character. */
  size?: number;
  /** Raise one arm in a little wave (plays a few times, then rests). */
  waving?: boolean;
  /** Pupils follow the pointer (off on touch devices and with reduced motion). */
  followPointer?: boolean;
  /**
   * Alive: floats, breathes, tilts its head now and then, and reacts when the expression changes.
   * Turn off for small repeated avatars (chat history) so only one Kairi moves at a time.
   */
  floating?: boolean;
  className?: string;
  /** Accessible name; leave empty when the character is decorative next to text that says the same. */
  label?: string;
};

/** A short body reaction played once each time the expression changes (CSS classes in globals.css). */
const REACTION: Partial<Record<KairiExpression, string>> = {
  happy: "kairi-hop",
  excited: "kairi-bounce",
  celebrating: "kairi-dance",
  laughing: "kairi-giggle",
  surprised: "kairi-jolt",
  empathetic: "kairi-nod",
  thinking: "kairi-ponder",
};

/**
 * Kairi: Talentra's companion. A squishy lilac mochi with a leaf sprout and a sakura clip, lit like a soft
 * 3D figure (gradients only, no blur filters, so it stays cheap to draw). Everything is SVG and CSS, so it
 * is crisp at any size and honours reduced motion. The character never changes between themes; only the
 * light around it does (a lavender glow, moon and stars in Midnight Serenity).
 */
export function Kairi({ expression = "happy", size = 96, waving, followPointer, floating = true, className, label }: Props) {
  const uid = useId().replace(/:/g, "");
  const pupils = useRef<SVGGElement>(null);
  const root = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (!followPointer) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    if (reduce || coarse) return;
    let frame = 0;
    function onMove(e: PointerEvent) {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const svg = root.current;
        const g = pupils.current;
        if (!svg || !g) return;
        const r = svg.getBoundingClientRect();
        const dx = e.clientX - (r.left + r.width / 2);
        const dy = e.clientY - (r.top + r.height * 0.55);
        const d = Math.hypot(dx, dy) || 1;
        const reach = Math.min(1, d / 260);
        g.style.transform = `translate(${((dx / d) * 1.8 * reach).toFixed(2)}px, ${((dy / d) * 1.5 * reach).toFixed(2)}px)`;
      });
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", onMove);
    };
  }, [followPointer]);

  const e = expression;
  const tilt = e === "curious" ? -7 : e === "thinking" ? 4 : e === "sleepy" ? 6 : e === "empathetic" ? -3 : 0;
  // Arm angles (degrees from hanging straight down; negative swings the right arm outwards).
  const right =
    e === "celebrating" ? -150 : waving ? -140 : e === "explaining" ? -105 : e === "excited" ? -60 : e === "laughing" ? -42 : e === "sleepy" ? -16 : -28;
  const left = e === "celebrating" ? 150 : e === "thinking" ? -40 : e === "excited" ? 60 : e === "laughing" ? 42 : e === "sleepy" ? 16 : 28;
  const g = (name: string) => `${name}-${uid}`;
  const url = (name: string) => `url(#${g(name)})`;

  return (
    <svg
      ref={root}
      viewBox="0 0 120 124"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={cn("kairi shrink-0 overflow-visible", className)}
      data-expression={e}
    >
      <defs>
        {/* Key light from the upper left: pearly top, lilac middle, deeper lilac at the edges */}
        <radialGradient id={g("body")} cx="0.4" cy="0.3" r="0.82">
          <stop offset="0%" stopColor="#fbf8ff" />
          <stop offset="34%" stopColor="#e9dfff" />
          <stop offset="72%" stopColor="#cfbffc" />
          <stop offset="100%" stopColor="#b8a3f5" />
        </radialGradient>
        {/* Warm strawberry-milk tint towards the bottom */}
        <linearGradient id={g("warm")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="45%" stopColor="#ffc6de" stopOpacity="0" />
          <stop offset="100%" stopColor="#ffbcd8" stopOpacity="0.7" />
        </linearGradient>
        {/* Bounce light on the lower right edge */}
        <radialGradient id={g("rim")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#fff2f8" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#fff2f8" stopOpacity="0" />
        </radialGradient>
        {/* Soft specular highlight */}
        <radialGradient id={g("spec")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={g("limb")} cx="0.35" cy="0.3" r="0.9">
          <stop offset="0%" stopColor="#f3eeff" />
          <stop offset="60%" stopColor="#dccfff" />
          <stop offset="100%" stopColor="#f5bfdc" />
        </radialGradient>
        <linearGradient id={g("eye")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1d1731" />
          <stop offset="55%" stopColor="#372a62" />
          <stop offset="100%" stopColor="#8a6ee8" />
        </linearGradient>
        <radialGradient id={g("blush")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ff94c0" stopOpacity="0.9" />
          <stop offset="100%" stopColor="#ff94c0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={g("petal")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#fff0f6" />
          <stop offset="100%" stopColor="#ff9fc6" />
        </linearGradient>
        <linearGradient id={g("leaf")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#d2f7e2" />
          <stop offset="100%" stopColor="#77cf9f" />
        </linearGradient>
        <radialGradient id={g("ground")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#6e55cb" stopOpacity="0.28" />
          <stop offset="100%" stopColor="#6e55cb" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={g("halo")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#b9a7f5" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#b9a7f5" stopOpacity="0" />
        </radialGradient>
        <clipPath id={g("clip")}>
          <path d={BODY} />
        </clipPath>
      </defs>

      {/* Midnight Serenity: a soft lavender glow behind Kairi (light only; the character is unchanged) */}
      <ellipse cx="60" cy="72" rx="58" ry="52" fill={url("halo")} className="hidden midnight:inline" />

      {/* contact shadow: shrinks a little as Kairi floats up */}
      <ellipse cx="60" cy="116" rx="30" ry="5" fill={url("ground")} className={cn(floating && "kairi-shadow")} />

      <g className={cn(floating && "kairi-hover")}>
        <g key={floating ? e : "still"} className={cn(floating && REACTION[e])} style={{ transformOrigin: "60px 112px" }}>
          <g className={cn(floating && "kairi-breathe")} style={{ transformOrigin: "60px 111px" }}>
            <g className={cn(floating && "kairi-idle")} style={{ transformOrigin: "60px 100px" }}>
              <g style={{ transform: `rotate(${tilt}deg)`, transformOrigin: "60px 74px", transition: "transform 300ms ease" }}>
                {/* little feet peeking out */}
                {[47, 73].map((x) => (
                  <g key={x}>
                    <ellipse cx={x} cy="109" rx="8.5" ry="5" fill={url("limb")} stroke="#b39cf2" strokeOpacity="0.5" strokeWidth="1.5" />
                    <ellipse cx={x - 2.5} cy="107.6" rx="3" ry="1.3" fill="#ffffff" opacity="0.6" />
                  </g>
                ))}

                {/* stubby arms, behind the body */}
                <Arm x={101} y={76} angle={right} fill={url("limb")} motion={waving && e !== "celebrating" ? "kairi-wave" : e === "explaining" ? "kairi-gesture" : undefined} />
                <Arm x={19} y={76} angle={left} fill={url("limb")} />

                {/* sprout: two leaves that sway (and droop a little when sleepy) */}
                <g style={{ transform: e === "sleepy" ? "rotate(18deg)" : undefined, transformOrigin: "60px 29px", transition: "transform 400ms ease" }}>
                  <g className="kairi-sprout" style={{ transformOrigin: "60px 29px" }}>
                    <path d="M60 29 C60 23 60 19 61 15" stroke="#6cc495" strokeWidth="2.4" strokeLinecap="round" fill="none" />
                    <path d="M60.5 18 C55 11 47 11 44 15 C49 20 56 21 60.5 18 Z" fill={url("leaf")} />
                    <path d="M61 16 C66 8 75 8 78 12 C73 18 66 19 61 16 Z" fill={url("leaf")} />
                    <path d="M60 17.5 C55 15 50 14.5 47 15.5" stroke="#5fb888" strokeWidth="0.9" strokeLinecap="round" fill="none" opacity="0.7" />
                    <path d="M61.5 15.5 C66 12.5 71 11.5 75 12" stroke="#5fb888" strokeWidth="0.9" strokeLinecap="round" fill="none" opacity="0.7" />
                    <path d="M49 14.2 C51 13 53 13 55 13.6" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" fill="none" opacity="0.7" />
                  </g>
                </g>

                {/* body: layered light makes the mochi feel round and squishy */}
                <path d={BODY} fill={url("body")} />
                <g clipPath={url("clip")}>
                  <rect x="10" y="26" width="100" height="90" fill={url("warm")} />
                  <ellipse cx="92" cy="98" rx="22" ry="16" fill={url("rim")} />
                  <ellipse cx="42" cy="44" rx="20" ry="12" fill={url("spec")} transform="rotate(-24 42 44)" opacity="0.8" />
                  {/* ambient occlusion where the body meets the ground */}
                  <ellipse cx="60" cy="116" rx="44" ry="10" fill="#9b82ee" opacity="0.22" />
                </g>
                <path d={BODY} fill="none" stroke="#a48cf0" strokeOpacity="0.55" strokeWidth="1.8" />
                {/* glossy shine */}
                <path d="M33 46 C37 38 45 34 52 33" stroke="#ffffff" strokeOpacity="0.95" strokeWidth="3.6" strokeLinecap="round" fill="none" />
                <circle cx="30" cy="53" r="2" fill="#ffffff" opacity="0.9" />

                {/* sakura hair clip */}
                <g transform="translate(88 38) rotate(18)">
                  {[0, 72, 144, 216, 288].map((a) => (
                    <path key={a} d="M0 0 C-4.6 -3 -4.4 -9 -1.4 -10.4 L0 -8.6 L1.4 -10.4 C4.4 -9 4.6 -3 0 0 Z" fill={url("petal")} stroke="#f58bb7" strokeWidth="0.6" strokeOpacity="0.6" transform={`rotate(${a})`} />
                  ))}
                  <circle r="2.4" fill="#ffd86b" />
                  <circle cx="-0.7" cy="-0.6" r="0.7" fill="#fff6c9" />
                </g>

                {/* the face sits a little low on the body: the classic "baby" proportion that reads as cute */}
                <g transform="translate(0 2.5)">
                <Brows e={e} />
                <Eyes e={e} pupils={pupils} eyeFill={url("eye")} />

                {/* blush with little kawaii hatch marks */}
                <g opacity={e === "empathetic" || e === "sleepy" ? 0.65 : 1}>
                  <ellipse cx="30" cy="82" rx={BRIGHT.has(e) ? 10.8 : 9.5} ry={BRIGHT.has(e) ? 6.4 : 5.8} fill={url("blush")} />
                  <ellipse cx="90" cy="82" rx={BRIGHT.has(e) ? 10.8 : 9.5} ry={BRIGHT.has(e) ? 6.4 : 5.8} fill={url("blush")} />
                  <g stroke="#f77fae" strokeWidth="1.1" strokeLinecap="round" opacity="0.55">
                    <path d="M26 83 l2 -3" /><path d="M30 83 l2 -3" /><path d="M34 83 l2 -3" />
                    <path d="M86 83 l2 -3" /><path d="M90 83 l2 -3" /><path d="M94 83 l2 -3" />
                  </g>
                </g>

                <Mouth e={e} />
                </g>
              </g>
            </g>
          </g>

          {/* extras that ride along with Kairi */}
          {e === "thinking" && (
            <g className="kairi-think" fill="#d6c9fd" stroke="#a993ee" strokeOpacity="0.5">
              <circle cx="98" cy="24" r="2.6" />
              <circle cx="105" cy="15" r="3.6" />
              <circle cx="113" cy="4" r="4.8" />
            </g>
          )}
          {(e === "excited" || e === "celebrating" || e === "laughing") && (
            <g className="kairi-sparkle">
              <Sparkle x={12} y={24} s={e === "laughing" ? 0.7 : 1} c="#ffd166" />
              <Sparkle x={110} y={30} s={0.8} c="#ff9fc4" />
              <Sparkle x={104} y={100} s={0.6} c="#8fd9b0" />
            </g>
          )}
          {e === "celebrating" && (
            <g opacity="0.9">
              <Heart x={20} y={100} s={0.55} />
            </g>
          )}
          {e === "empathetic" && (
            <g className="kairi-heart">
              <Heart x={17} y={34} s={0.95} />
            </g>
          )}
          {e === "curious" && (
            <g>
              <text x="100" y="34" className="kairi-pop font-display" fontSize="17" fontWeight="800" fill="#a48cf0">?</text>
              <g className="kairi-sparkle"><Sparkle x={16} y={30} s={0.7} c="#ffd166" /></g>
            </g>
          )}
          {e === "sleepy" && (
            <g className="font-display" fontWeight="800" fill="#a48cf0">
              <text x="24" y="42" fontSize="9" className="kairi-z">z</text>
              <text x="15" y="31" fontSize="12" className="kairi-z">z</text>
              <text x="4" y="18" fontSize="15" className="kairi-z">Z</text>
            </g>
          )}
          {e === "surprised" && (
            <g stroke="#8f78e3" strokeWidth="2" strokeLinecap="round" opacity="0.7">
              <path d="M16 34 l-6 -5" /><path d="M23 26 l-3 -7" /><path d="M104 34 l6 -5" /><path d="M97 26 l3 -7" />
            </g>
          )}
        </g>
      </g>

      {/* Midnight Serenity: a little crescent moon and two faint stars around Kairi, only in the dark theme */}
      <g className="kairi-night hidden midnight:inline" aria-hidden>
        <path d="M0 -6 A6 6 0 1 0 0 6 A7.5 7.5 0 0 1 0 -6 Z" transform="translate(107 13) rotate(-20)" fill="#e8d69b" />
        <path className="kairi-night-star" d="M15 22 l1 2.6 2.6 1 -2.6 1 -1 2.6 -1 -2.6 -2.6 -1 2.6 -1 Z" fill="#f1eff8" />
        <path className="kairi-night-star" d="M112 44 l0.7 1.8 1.8 0.7 -1.8 0.7 -0.7 1.8 -0.7 -1.8 -1.8 -0.7 1.8 -0.7 Z" fill="#a9c8e8" />
      </g>
    </svg>
  );
}

/** The upbeat moods: rosier cheeks and star glints in the eyes. */
const BRIGHT = new Set<KairiExpression>(["happy", "excited", "curious", "explaining", "surprised"]);

const BODY = "M60 27 C86 27 104 46 106 74 C108 99 89 111 60 111 C31 111 12 99 14 74 C16 46 34 27 60 27 Z";

/** A soft rounded arm that pivots at the shoulder; `angle` 0 hangs straight down. */
function Arm({ x, y, angle, fill, motion }: { x: number; y: number; angle: number; fill: string; motion?: string }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`} style={{ transition: "transform 300ms ease" }}>
      <g className={motion} style={{ transformOrigin: "0px 0px" }}>
        <ellipse cx="0" cy="9" rx="6" ry="9.5" fill={fill} stroke="#a48cf0" strokeOpacity="0.55" strokeWidth="1.7" />
        <ellipse cx="-1.8" cy="5.5" rx="1.8" ry="3.2" fill="#ffffff" opacity="0.55" />
      </g>
    </g>
  );
}

function Heart({ x, y, s }: { x: number; y: number; s: number }) {
  return <path transform={`translate(${x} ${y}) scale(${s})`} d="M0 -2 c-3-5 -10-3 -9 2 c1 4 9 8 9 8 c0 0 8-4 9-8 c1-5 -6-7 -9-2z" fill="#ff9fc4" />;
}

function Sparkle({ x, y, s, c }: { x: number; y: number; s: number; c: string }) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${s})`}
      d="M0 -8 C1 -2 2 -1 8 0 C2 1 1 2 0 8 C-1 2 -2 1 -8 0 C-2 -1 -1 -2 0 -8 Z"
      fill={c}
    />
  );
}

const INK = "#2b2342";

function Brows({ e }: { e: KairiExpression }) {
  const paths: Partial<Record<KairiExpression, [string, string]>> = {
    empathetic: ["M37 59 C40 57 43 56 47 56.5", "M73 56.5 C77 56 80 57 83 59"],
    surprised: ["M37 54 C40 51 44 51 47 52.5", "M73 52.5 C76 51 80 51 83 54"],
    happy: ["M38 57 C40.5 54.6 44.5 54.6 47 56.6", "M73 56.6 C75.5 54.6 79.5 54.6 82 57"],
    excited: ["M37.5 55.2 C40 52 44.5 52 47 54.6", "M73 54.6 C75.5 52 80 52 82.5 55.2"],
    curious: ["M38 57.6 C40.5 55.6 44.5 55.6 47 57", "M73 52.8 C75.5 49.6 80 49.6 82.5 52.4"],
    thinking: ["M37 57 C40 55.5 44 55.5 47 56.5", "M73 58 C76 58 80 59 83 60.5"],
    explaining: ["M37 57 C40 55 44 55 47 56", "M73 56 C76 55 80 55 83 57"],
  };
  const p = paths[e];
  if (!p) return null;
  return (
    <g stroke={INK} strokeWidth="2" strokeLinecap="round" opacity="0.5" fill="none">
      <path d={p[0]} />
      <path d={p[1]} />
    </g>
  );
}

function Eyes({ e, pupils, eyeFill }: { e: KairiExpression; pupils: React.RefObject<SVGGElement | null>; eyeFill: string }) {
  if (e === "celebrating" || e === "laughing") {
    // happy closed eyes: ^ ^
    return (
      <g stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" fill="none">
        <path d="M36 72 C38.5 65 46.5 65 49 72" />
        <path d="M71 72 C73.5 65 81.5 65 84 72" />
      </g>
    );
  }
  if (e === "sleepy") {
    // relaxed, peaceful closed eyes with tiny lashes
    return (
      <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M36.5 70 C39 74 46 74 48.5 70" />
        <path d="M71.5 70 C74 74 81 74 83.5 70" />
        <path d="M37 72.6 l-2.2 1.4 M83 72.6 l2.2 1.4" strokeWidth="1.6" />
      </g>
    );
  }
  const big = e === "surprised" || e === "excited";
  const rx = big ? 7.8 : 7.3;
  const ry = (big ? 9.4 : 8.9) * (e === "empathetic" ? 0.9 : 1);
  const small = 1;
  // Where Kairi is looking: up for thinking, a touch down for empathy.
  const look = e === "thinking" ? "translate(1.4 -2.6)" : e === "empathetic" ? "translate(0 0.8)" : undefined;
  return (
    <g className="kairi-blink" style={{ transformOrigin: "60px 70px" }}>
      <g ref={pupils} style={{ transition: "transform 120ms linear" }}>
        <g transform={look} style={{ transition: "transform 300ms ease" }}>
          {[
            { cx: 42.5, k: small, side: -1 },
            { cx: 77.5, k: 1, side: 1 },
          ].map(({ cx, k, side }) => (
            <g key={cx}>
              <ellipse cx={cx} cy="70" rx={rx * k} ry={ry * k} fill={eyeFill} />
              {/* glowing lower iris and a pink reflection give the eye depth */}
              <ellipse cx={cx} cy={70 + ry * k * 0.5} rx={rx * k * 0.66} ry={ry * k * 0.32} fill="#c7b3ff" opacity="0.6" />
              <ellipse cx={cx + 2.4 * k} cy={70 + ry * k * 0.55} rx={1.6 * k} ry={1 * k} fill="#ffb3d6" opacity="0.55" />
              {/* sparkly highlights */}
              <circle cx={cx + 2.3 * k} cy={70 - 3.3 * k} r={(big ? 3.1 : 2.8) * k} fill="#ffffff" />
              <circle cx={cx - 2.7 * k} cy={70 + 2.3 * k} r={1.25 * k} fill="#ffffff" opacity="0.9" />
              {e === "excited" && <Sparkle x={cx + 2.3 * k} y={70 - 3.3 * k} s={0.4} c="#ffffff" />}
              {BRIGHT.has(e) && e !== "excited" && <Sparkle x={cx + 3.4 * k} y={70 + 1.6 * k} s={0.22} c="#ffffff" />}
              {/* a tiny lash flick at the outer corner */}
              <path
                d={`M${cx + side * rx * k * 0.92} ${70 - ry * k * 0.45} l${side * 2.4} -1.8`}
                stroke={INK}
                strokeWidth="1.6"
                strokeLinecap="round"
              />
            </g>
          ))}
        </g>
      </g>
    </g>
  );
}

function Mouth({ e }: { e: KairiExpression }) {
  switch (e) {
    case "excited":
    case "celebrating":
      // a big open grin
      return (
        <g>
          <path d="M51.5 78.6 C52.5 92 67.5 92 68.5 78.6 C62.5 80.2 57.5 80.2 51.5 78.6 Z" fill={INK} />
          <path d="M55 87.4 C57.6 90.6 62.4 90.6 65 87.4 C62.4 85.6 57.6 85.6 55 87.4 Z" fill="#ff8fb5" />
          <path d="M53.6 79.7 C57.8 80.8 62.2 80.8 66.4 79.7" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity="0.85" fill="none" />
        </g>
      );
    case "laughing":
      return (
        <g>
          <path d="M52.5 78.5 C53.5 91.5 66.5 91.5 67.5 78.5 C62.5 80 57.5 80 52.5 78.5 Z" fill={INK} />
          <path d="M55.5 87 C58 90 62 90 64.5 87 C62 85.2 58 85.2 55.5 87 Z" fill="#ff8fb5" />
          <path d="M54.5 79.6 C58 80.6 62 80.6 65.5 79.6" stroke="#ffffff" strokeWidth="1.2" strokeLinecap="round" opacity="0.9" fill="none" />
        </g>
      );
    case "surprised":
      return <ellipse cx="60" cy="83" rx="3.6" ry="4.6" fill={INK} />;
    case "curious":
      // a delighted little "ooh!" smile, tilted to one side
      return (
        <g>
          <path d="M54.5 79.6 C55.8 89.4 66.4 89 68 79.8 C63.4 81.2 59.2 81.2 54.5 79.6 Z" fill={INK} />
          <path d="M57.6 85.8 C59.8 88.2 63.6 88.2 65.6 85.8 C63.4 84.4 59.8 84.4 57.6 85.8 Z" fill="#ff8fb5" />
        </g>
      );
    case "sleepy":
      return <ellipse cx="60" cy="82.5" rx="2.2" ry="1.8" fill={INK} opacity="0.85" />;
    case "thinking":
      // a confident little "I've got this" half-smile
      return <path d="M54.5 82 C57.5 85.4 62.8 85.6 66.4 80.6" stroke={INK} strokeWidth="2.2" strokeLinecap="round" fill="none" />;
    case "empathetic":
      return <path d="M55.5 82 C58 84.5 62 84.5 64.5 82" stroke={INK} strokeWidth="2.1" strokeLinecap="round" fill="none" />;
    case "explaining":
      return (
        <g>
          <path d="M54.5 79.5 C55.5 86.5 64.5 86.5 65.5 79.5 C61.5 80.5 58.5 80.5 54.5 79.5 Z" fill={INK} />
          <path d="M57.5 83.8 C59 85.3 61 85.3 62.5 83.8 C61 83 59 83 57.5 83.8 Z" fill="#ff8fb5" />
        </g>
      );
    default:
      // an open cat grin: the "ω" dip on top, a happy smile below
      return (
        <g>
          <path d="M52.8 79.2 C55 80.8 58 80.9 60 79.6 C62 80.9 65 80.8 67.2 79.2 C66.4 90.4 53.6 90.4 52.8 79.2 Z" fill={INK} strokeLinejoin="round" />
          <path d="M55.8 86.6 C58 89.4 62 89.4 64.2 86.6 C62 85 58 85 55.8 86.6 Z" fill="#ff8fb5" />
        </g>
      );
  }
}
