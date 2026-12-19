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
  | "surprised";

type Props = {
  expression?: KairiExpression;
  /** Pixel size of the square character. */
  size?: number;
  /** Raise one arm in a little wave (plays a few times, then rests). */
  waving?: boolean;
  /** Pupils follow the pointer (off on touch devices and with reduced motion). */
  followPointer?: boolean;
  /** Gentle idle float. */
  floating?: boolean;
  className?: string;
  /** Accessible name; leave empty when the character is decorative next to text that says the same. */
  label?: string;
};

/**
 * Kairi: Talentra's companion. A squishy pastel mochi with a leaf sprout and a sakura clip. Everything is SVG
 * and CSS (no animation library), so it is light, crisp at any size, and honours reduced motion.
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
  const bouncy = e === "excited" || e === "celebrating";
  const tilt = e === "curious" ? -7 : e === "thinking" ? 4 : 0;
  // Arm angles (degrees from hanging straight down; negative swings the right arm outwards).
  const right = e === "celebrating" ? -150 : waving ? -140 : e === "explaining" ? -105 : e === "excited" ? -60 : -28;
  const left = e === "celebrating" ? 150 : e === "thinking" ? -40 : e === "excited" ? 60 : 28;
  const g = (name: string) => `${name}-${uid}`;

  return (
    <svg
      ref={root}
      viewBox="0 0 120 124"
      width={size}
      height={size}
      role={label ? "img" : undefined}
      aria-label={label || undefined}
      aria-hidden={label ? undefined : true}
      className={cn("kairi shrink-0 overflow-visible", floating && "kairi-float", bouncy && "kairi-bounce", className)}
      data-expression={e}
    >
      <defs>
        <linearGradient id={g("body")} x1="0.3" y1="0" x2="0.6" y2="1">
          <stop offset="0%" stopColor="#ece4ff" />
          <stop offset="48%" stopColor="#d3c5fd" />
          <stop offset="100%" stopColor="#ffcfe2" />
        </linearGradient>
        <radialGradient id={g("shade")} cx="0.5" cy="0.35" r="0.75">
          <stop offset="70%" stopColor="#a88ff0" stopOpacity="0" />
          <stop offset="100%" stopColor="#a88ff0" stopOpacity="0.28" />
        </radialGradient>
        <linearGradient id={g("limb")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ddd1ff" />
          <stop offset="100%" stopColor="#f6c9e6" />
        </linearGradient>
        <linearGradient id={g("eye")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#2b2342" />
          <stop offset="62%" stopColor="#3d3163" />
          <stop offset="100%" stopColor="#7e64d6" />
        </linearGradient>
        <radialGradient id={g("blush")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#ff9cc4" stopOpacity="0.85" />
          <stop offset="100%" stopColor="#ff9cc4" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={g("petal")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#ffe3ef" />
          <stop offset="100%" stopColor="#ff9fc6" />
        </linearGradient>
        <radialGradient id={g("halo")} cx="0.5" cy="0.5" r="0.5">
          <stop offset="0%" stopColor="#b9a7f5" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#b9a7f5" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={g("leaf")} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#c6f3da" />
          <stop offset="100%" stopColor="#7fd3a5" />
        </linearGradient>
      </defs>

      {/* Midnight Serenity: a soft lavender glow behind Kairi */}
      <ellipse cx="60" cy="72" rx="58" ry="52" fill={`url(#${g("halo")})`} className="hidden midnight:inline" />

      {/* soft ground shadow */}
      <ellipse cx="60" cy="117" rx="28" ry="4" fill="#6e55cb" opacity="0.12" />

      <g style={{ transform: `rotate(${tilt}deg)`, transformOrigin: "60px 74px", transition: "transform 300ms ease" }}>
        {/* little feet peeking out */}
        <ellipse cx="47" cy="109" rx="8.5" ry="5" fill={`url(#${g("limb")})`} stroke="#b39cf2" strokeOpacity="0.55" strokeWidth="1.6" />
        <ellipse cx="73" cy="109" rx="8.5" ry="5" fill={`url(#${g("limb")})`} stroke="#b39cf2" strokeOpacity="0.55" strokeWidth="1.6" />

        {/* stubby arms, behind the body */}
        <Arm x={101} y={76} angle={right} fill={`url(#${g("limb")})`} wave={!!waving && e !== "celebrating"} />
        <Arm x={19} y={76} angle={left} fill={`url(#${g("limb")})`} />

        {/* sprout: two leaves that sway */}
        <g className="kairi-sprout" style={{ transformOrigin: "60px 29px" }}>
          <path d="M60 29 C60 23 60 19 61 15" stroke="#6cc495" strokeWidth="2.4" strokeLinecap="round" fill="none" />
          <path d="M60.5 18 C55 11 47 11 44 15 C49 20 56 21 60.5 18 Z" fill={`url(#${g("leaf")})`} />
          <path d="M61 16 C66 8 75 8 78 12 C73 18 66 19 61 16 Z" fill={`url(#${g("leaf")})`} />
          <path d="M60 17.5 C55 15 50 14.5 47 15.5" stroke="#5fb888" strokeWidth="0.9" strokeLinecap="round" fill="none" opacity="0.7" />
          <path d="M61.5 15.5 C66 12.5 71 11.5 75 12" stroke="#5fb888" strokeWidth="0.9" strokeLinecap="round" fill="none" opacity="0.7" />
        </g>

        {/* body: a squishy mochi with a soft sticker outline */}
        <path d={BODY} fill={`url(#${g("body")})`} />
        <path d={BODY} fill={`url(#${g("shade")})`} />
        <path d={BODY} fill="none" stroke="#a993ee" strokeOpacity="0.6" strokeWidth="2" />
        {/* glossy shine */}
        <path d="M33 45 C37 37 45 33 52 32" stroke="#ffffff" strokeOpacity="0.9" strokeWidth="4" strokeLinecap="round" fill="none" />
        <circle cx="30" cy="52" r="2.2" fill="#ffffff" opacity="0.85" />

        {/* sakura hair clip */}
        <g transform="translate(88 38) rotate(18)">
          {[0, 72, 144, 216, 288].map((a) => (
            <path key={a} d="M0 0 C-4.6 -3 -4.4 -9 -1.4 -10.4 L0 -8.6 L1.4 -10.4 C4.4 -9 4.6 -3 0 0 Z" fill={`url(#${g("petal")})`} stroke="#f58bb7" strokeWidth="0.6" strokeOpacity="0.6" transform={`rotate(${a})`} />
          ))}
          <circle r="2.4" fill="#ffd86b" />
          <circle cx="-0.7" cy="-0.6" r="0.7" fill="#fff6c9" />
        </g>

        <Brows e={e} />
        <Eyes e={e} pupils={pupils} eyeFill={`url(#${g("eye")})`} />

        {/* blush with little kawaii hatch marks */}
        <g opacity={e === "empathetic" ? 0.6 : 1}>
          <ellipse cx="30" cy="82" rx="9" ry="5.5" fill={`url(#${g("blush")})`} />
          <ellipse cx="90" cy="82" rx="9" ry="5.5" fill={`url(#${g("blush")})`} />
          <g stroke="#f77fae" strokeWidth="1.1" strokeLinecap="round" opacity="0.55">
            <path d="M26 83 l2 -3" /><path d="M30 83 l2 -3" /><path d="M34 83 l2 -3" />
            <path d="M86 83 l2 -3" /><path d="M90 83 l2 -3" /><path d="M94 83 l2 -3" />
          </g>
        </g>

        <Mouth e={e} />
      </g>

      {/* extras outside the tilt */}
      {e === "thinking" && (
        <g className="kairi-think" fill="#c9b8fb" stroke="#a993ee" strokeOpacity="0.5">
          <circle cx="98" cy="24" r="2.6" />
          <circle cx="105" cy="15" r="3.6" />
          <circle cx="113" cy="4" r="4.8" />
        </g>
      )}
      {(e === "excited" || e === "celebrating") && (
        <g className="kairi-sparkle">
          <Sparkle x={12} y={24} s={1} c="#ffd166" />
          <Sparkle x={110} y={30} s={0.8} c="#ff9fc4" />
          <Sparkle x={104} y={100} s={0.6} c="#8fd9b0" />
        </g>
      )}
      {e === "celebrating" && (
        <g fill="#ffb3d1" opacity="0.9">
          <Heart x={20} y={100} s={0.55} />
        </g>
      )}
      {e === "empathetic" && (
        <g className="kairi-heart">
          <Heart x={17} y={34} s={0.95} />
        </g>
      )}
      {e === "surprised" && (
        <g stroke="#8f78e3" strokeWidth="2" strokeLinecap="round" opacity="0.7">
          <path d="M16 34 l-6 -5" /><path d="M23 26 l-3 -7" /><path d="M104 34 l6 -5" /><path d="M97 26 l3 -7" />
        </g>
      )}
      {/* Midnight Serenity: a little crescent moon and two faint stars, drawn only in the dark theme */}
      <g className="kairi-night hidden midnight:inline" aria-hidden>
        <path d="M0 -6 A6 6 0 1 0 0 6 A7.5 7.5 0 0 1 0 -6 Z" transform="translate(107 13) rotate(-20)" fill="#e8d69b" />
        <path className="kairi-night-star" d="M15 22 l1 2.6 2.6 1 -2.6 1 -1 2.6 -1 -2.6 -2.6 -1 2.6 -1 Z" fill="#f1eff8" />
        <path className="kairi-night-star" d="M112 44 l0.7 1.8 1.8 0.7 -1.8 0.7 -0.7 1.8 -0.7 -1.8 -1.8 -0.7 1.8 -0.7 Z" fill="#a9c8e8" />
      </g>
    </svg>
  );
}

const BODY = "M60 27 C86 27 104 46 106 74 C108 99 89 111 60 111 C31 111 12 99 14 74 C16 46 34 27 60 27 Z";

/** A soft rounded arm that pivots at the shoulder; `angle` 0 hangs straight down. */
function Arm({ x, y, angle, fill, wave }: { x: number; y: number; angle: number; fill: string; wave?: boolean }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`} style={{ transition: "transform 300ms ease" }}>
      <g className={cn(wave && "kairi-wave")} style={{ transformOrigin: "0px 0px" }}>
        <ellipse cx="0" cy="9" rx="6" ry="9.5" fill={fill} stroke="#a993ee" strokeOpacity="0.6" strokeWidth="1.8" />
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
    curious: ["M37 58 C40 57 44 57 47 58", "M73 53.5 C76 51.5 80 51.5 83 53.5"],
    thinking: ["M37 57 C40 55.5 44 55.5 47 56.5", "M73 58 C76 58 80 59 83 60.5"],
    explaining: ["M37 57 C40 55 44 55 47 56", "M73 56 C76 55 80 55 83 57"],
  };
  const p = paths[e];
  if (!p) return null;
  return (
    <g stroke={INK} strokeWidth="2" strokeLinecap="round" opacity="0.55" fill="none">
      <path d={p[0]} />
      <path d={p[1]} />
    </g>
  );
}

function Eyes({ e, pupils, eyeFill }: { e: KairiExpression; pupils: React.RefObject<SVGGElement | null>; eyeFill: string }) {
  if (e === "celebrating") {
    // happy closed eyes
    return (
      <g stroke={INK} strokeWidth="3" strokeLinecap="round" fill="none">
        <path d="M36 71 C38.5 64.5 46.5 64.5 49 71" />
        <path d="M71 71 C73.5 64.5 81.5 64.5 84 71" />
      </g>
    );
  }
  const big = e === "surprised";
  const rx = big ? 7.4 : 6.6;
  const ry = big ? 8.8 : 8.2;
  const small = e === "curious" ? 0.85 : 1;
  return (
    <g className="kairi-blink" style={{ transformOrigin: "60px 70px" }}>
      <g ref={pupils} style={{ transition: "transform 120ms linear" }}>
        <g transform={e === "thinking" ? "translate(-1.5 -2)" : undefined}>
          {[
            { cx: 42.5, k: small },
            { cx: 77.5, k: 1 },
          ].map(({ cx, k }) => (
            <g key={cx}>
              <ellipse cx={cx} cy="70" rx={rx * k} ry={ry * k} fill={eyeFill} />
              {/* lavender glow at the bottom of the eye */}
              <ellipse cx={cx} cy={70 + ry * k * 0.55} rx={rx * k * 0.62} ry={ry * k * 0.28} fill="#b9a7f5" opacity="0.55" />
              {/* sparkly highlights */}
              <circle cx={cx + 2.2 * k} cy={70 - 3.2 * k} r={(big ? 3 : 2.7) * k} fill="#ffffff" />
              <circle cx={cx - 2.6 * k} cy={70 + 2.2 * k} r={1.3 * k} fill="#ffffff" opacity="0.9" />
              {e === "excited" && <Sparkle x={cx + 2.2 * k} y={70 - 3.2 * k} s={0.38} c="#ffffff" />}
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
      return (
        <g>
          <path d="M53.5 79 C54.5 89 65.5 89 66.5 79 C62 80.2 58 80.2 53.5 79 Z" fill={INK} />
          <path d="M56 85.5 C58 88 62 88 64 85.5 C62 84 58 84 56 85.5 Z" fill="#ff8fb5" />
        </g>
      );
    case "surprised":
      return <ellipse cx="60" cy="83" rx="3.6" ry="4.6" fill={INK} />;
    case "curious":
      return <ellipse cx="61.5" cy="82" rx="2.4" ry="2.7" fill={INK} />;
    case "thinking":
      return <path d="M55 82.5 C57 80.5 59 80.5 60.5 82.5 C62 84.5 64 84.5 66 82.5" stroke={INK} strokeWidth="2" strokeLinecap="round" fill="none" />;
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
      // tiny "ω" cat smile
      return <path d="M53.5 79.5 C54.5 83.5 59 83.5 60 80.2 C61 83.5 65.5 83.5 66.5 79.5" stroke={INK} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" fill="none" />;
  }
}
