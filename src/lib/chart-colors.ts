"use client";

import type { CSSProperties } from "react";
import { useTheme } from "@/components/theme-toggle";

type ChartColors = {
  /** The one data colour per chart. */
  series: string;
  grid: string;
  tick: string;
  cursor: string;
  /** Spread onto Recharts' <Tooltip>; empty in the light themes, which keep its default white box. */
  tooltip: { contentStyle?: CSSProperties; labelStyle?: CSSProperties; itemStyle?: CSSProperties };
};

/** The light themes keep the chart colours they always had (indigo validated on white). */
const LIGHT: ChartColors = {
  series: "#4747e2",
  grid: "#e5e7ef",
  tick: "#6b7287",
  cursor: "rgba(71,71,226,0.06)",
  tooltip: {},
};

/** Midnight Serenity: muted lavender data on the dark card (8:1), quiet gridlines, readable labels (5.7:1). */
const MIDNIGHT: ChartColors = {
  series: "#b9a7f5",
  grid: "rgba(210,200,240,0.1)",
  tick: "#a29fb6",
  cursor: "rgba(185,167,245,0.08)",
  tooltip: {
    contentStyle: { background: "#222235", border: "1px solid rgba(210,200,240,0.18)", borderRadius: 11, color: "#f1eff8", boxShadow: "0 8px 18px -6px rgb(0 0 0 / 0.45)" },
    labelStyle: { color: "#f1eff8" },
    itemStyle: { color: "#c7b9f8" },
  },
};

/** Chart colours for the current look. SVG chart attributes can't read CSS variables reliably, so they come from here. */
export function useChartColors(): ChartColors {
  return useTheme() === "midnight" ? MIDNIGHT : LIGHT;
}
