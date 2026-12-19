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
 * Kairi: Talentra's companion. A soft mochi-shaped spirit with a sakura sprout. Everything is SVG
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
        g.style.transform = `translate(${((dx / d) * 2.6 * reach).toFixed(2)}px, ${((dy / d) * 2.2 * reach).toFixed(2)}px)`;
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
  const armsUp = e === "celebrating";
  const tilt = e === "curious" ? -7 : e === "thinking" ? 4 : 0;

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
        <linearGradient id={`kb-${uid}`} x1="0.2" y1="0" x2="0.8" y2="1">
          <stop offset="0%" stopColor="#d9cdff" />
          <stop offset="55%" stopColor="#c7b6fa" />
          <stop offset="100%" stopColor="#ffc6de" />
        </linearGradient>
        <radialGradient id={`kh-${uid}`} cx="0.35" cy="0.3" r="0.6">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.75" />
          <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* ground shadow */}
      <ellipse cx="60" cy="117" rx="30" ry="4.5" fill="#28243a" opacity="0.1" className="kairi-shadow" />

      <g style={{ transform: `rotate(${tilt}deg)`, transformOrigin: "60px 70px", transition: "transform 300ms ease" }}>
        {/* arms (behind the body) */}
        <g className={cn(waving && !armsUp && "kairi-wave")} style={{ transformOrigin: "98px 70px" }}>
          <path
            d={armsUp ? "M96 62 C104 52 110 42 108 34" : e === "explaining" ? "M97 66 C108 60 114 52 114 44" : "M98 72 C106 74 110 80 108 86"}
            stroke="#c4b2f8" strokeWidth="9" strokeLinecap="round" fill="none"
          />
        </g>
        <path
          d={armsUp ? "M24 62 C16 52 10 42 12 34" : e === "thinking" ? "M24 74 C30 84 40 86 46 82" : "M22 72 C14 74 10 80 12 86"}
          stroke="#d2c3fb" strokeWidth="9" strokeLinecap="round" fill="none"
        />

        {/* sakura sprout */}
        <g className="kairi-sprout" style={{ transformOrigin: "60px 22px" }}>
          <path d="M60 22 C60 15 61 10 63 6" stroke="#7fcf9f" strokeWidth="2.6" strokeLinecap="round" fill="none" />
          <path d="M61 14 C66 9 72 10 74 13 C69 16 64 16 61 14 Z" fill="#a6e6c3" />
          <g transform="translate(63 5)">
            {[0, 72, 144, 216, 288].map((a) => (
              <ellipse key={a} cx="0" cy="-4.2" rx="3.1" ry="4.4" fill="#ffb8d4" transform={`rotate(${a})`} />
            ))}
            <circle r="2.1" fill="#ffe27a" />
          </g>
        </g>

        {/* body */}
        <path d="M60 20 C89 20 105 42 105 68 C105 95 87 108 60 108 C33 108 15 95 15 68 C15 42 31 20 60 20 Z" fill={`url(#kb-${uid})`} />
        <path d="M60 20 C89 20 105 42 105 68 C105 95 87 108 60 108 C33 108 15 95 15 68 C15 42 31 20 60 20 Z" fill={`url(#kh-${uid})`} />
        <path d="M36 98 C46 104 74 104 84 98" stroke="#ffffff" strokeOpacity="0.35" strokeWidth="2" strokeLinecap="round" fill="none" />

        {/* brows */}
        <Brows e={e} />

        {/* eyes */}
        <Eyes e={e} pupils={pupils} />

        {/* cheeks */}
        <ellipse cx="33" cy="76" rx="7" ry="4" fill="#ff9fc4" opacity={e === "empathetic" ? 0.35 : 0.55} />
        <ellipse cx="87" cy="76" rx="7" ry="4" fill="#ff9fc4" opacity={e === "empathetic" ? 0.35 : 0.55} />

        {/* mouth */}
        <Mouth e={e} />
      </g>

      {/* extras outside the tilt */}
      {e === "thinking" && (
        <g className="kairi-think" fill="#b9a7f5">
          <circle cx="98" cy="22" r="3" />
          <circle cx="106" cy="14" r="4" />
          <circle cx="114" cy="4" r="5" />
        </g>
      )}
      {(e === "excited" || e === "celebrating") && (
        <g className="kairi-sparkle">
          <Sparkle x={12} y={20} s={1} c="#ffd166" />
          <Sparkle x={108} y={26} s={0.8} c="#ff9fc4" />
          <Sparkle x={100} y={98} s={0.6} c="#8fd9b0" />
        </g>
      )}
      {e === "empathetic" && (
        <path className="kairi-heart" d="M104 30 c-3-5 -10-3 -9 2 c1 4 9 8 9 8 c0 0 8-4 9-8 c1-5 -6-7 -9-2z" fill="#ff9fc4" />
      )}
      {e === "surprised" && (
        <g stroke="#28243a" strokeWidth="2" strokeLinecap="round" opacity="0.6">
          <path d="M14 30 l-6 -5" /><path d="M20 22 l-3 -7" /><path d="M106 30 l6 -5" /><path d="M100 22 l3 -7" />
        </g>
      )}
    </svg>
  );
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

function Brows({ e }: { e: KairiExpression }) {
  const ink = "#28243a";
  switch (e) {
    case "empathetic":
      return (
        <g stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.75">
          <path d="M37 48 C41 45 45 44 49 45" />
          <path d="M71 45 C75 44 79 45 83 48" />
        </g>
      );
    case "surprised":
      return (
        <g stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.75">
          <path d="M37 42 C41 38 46 38 50 40" />
          <path d="M70 40 C74 38 79 38 83 42" />
        </g>
      );
    case "curious":
      return (
        <g stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.75">
          <path d="M37 46 C41 44 46 44 50 46" />
          <path d="M70 41 C74 38 79 38 83 41" />
        </g>
      );
    case "thinking":
      return (
        <g stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.75">
          <path d="M37 45 C41 43 46 43 50 44" />
          <path d="M70 46 C74 46 79 47 83 49" />
        </g>
      );
    case "explaining":
      return (
        <g stroke={ink} strokeWidth="2.4" strokeLinecap="round" opacity="0.7">
          <path d="M37 45 C41 42 46 42 50 44" />
          <path d="M70 44 C74 42 79 42 83 45" />
        </g>
      );
    default:
      return null;
  }
}

function Eyes({ e, pupils }: { e: KairiExpression; pupils: React.RefObject<SVGGElement | null> }) {
  const ink = "#28243a";
  if (e === "celebrating" || e === "excited") {
    // happy closed "^ ^" eyes for celebrating; sparkling stars for excited
    if (e === "celebrating") {
      return (
        <g stroke={ink} strokeWidth="3.2" strokeLinecap="round" fill="none">
          <path d="M36 62 C39 55 47 55 50 62" />
          <path d="M70 62 C73 55 81 55 84 62" />
        </g>
      );
    }
  }
  const big = e === "surprised";
  const rx = big ? 8.5 : 7.5;
  const ry = big ? 9.5 : 9;
  const leftScale = e === "curious" ? 0.86 : 1;
  return (
    <g className="kairi-blink" style={{ transformOrigin: "60px 60px" }}>
      <ellipse cx="43" cy="60" rx={rx * leftScale} ry={ry * leftScale} fill={ink} />
      <ellipse cx="77" cy="60" rx={rx} ry={ry} fill={ink} />
      <g ref={pupils} style={{ transition: "transform 120ms linear" }}>
        <g transform={e === "thinking" ? "translate(-2 -3)" : undefined}>
          <circle cx="46" cy="56" r={big ? 3.4 : 3} fill="#ffffff" />
          <circle cx="40.5" cy="64" r="1.5" fill="#ffffff" opacity="0.85" />
          <circle cx="80" cy="56" r={big ? 3.4 : 3} fill="#ffffff" />
          <circle cx="74.5" cy="64" r="1.5" fill="#ffffff" opacity="0.85" />
          {e === "excited" && (
            <>
              <Sparkle x={43} y={60} s={0.42} c="#fff3b0" />
              <Sparkle x={77} y={60} s={0.42} c="#fff3b0" />
            </>
          )}
        </g>
      </g>
    </g>
  );
}

function Mouth({ e }: { e: KairiExpression }) {
  const ink = "#28243a";
  switch (e) {
    case "excited":
    case "celebrating":
      return (
        <g>
          <path d="M49 78 C52 92 68 92 71 78 Z" fill={ink} />
          <path d="M53 86 C57 90 63 90 67 86 C63 84 57 84 53 86 Z" fill="#ff8fb5" />
        </g>
      );
    case "surprised":
      return <ellipse cx="60" cy="84" rx="5" ry="6" fill={ink} />;
    case "curious":
      return <circle cx="62" cy="82" r="3.4" fill={ink} />;
    case "thinking":
      return <path d="M55 83 C59 81 64 81 67 82" stroke={ink} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
    case "empathetic":
      return <path d="M53 82 C57 85 63 85 67 82" stroke={ink} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
    case "explaining":
      return (
        <g>
          <path d="M51 79 C54 88 66 88 69 79 Z" fill={ink} />
        </g>
      );
    default:
      return <path d="M51 79 C55 87 65 87 69 79" stroke={ink} strokeWidth="2.8" strokeLinecap="round" fill="none" />;
  }
}
