/**
 * The looks Talentra offers, chosen per browser:
 * "kairi" is the pastel theme (default), "classic" the original navy theme, "midnight" Midnight Serenity (dark).
 */
export type Theme = "kairi" | "classic" | "midnight";

export const THEMES: readonly Theme[] = ["kairi", "classic", "midnight"];

export const THEME_KEY = "talentra-theme";

export function isTheme(value: unknown): value is Theme {
  return typeof value === "string" && (THEMES as readonly string[]).includes(value);
}

/**
 * Runs before the page paints (inlined in <head>) so the saved look applies without a flash.
 * Kept tiny and self-contained: it cannot import anything.
 */
export const THEME_BOOT_SCRIPT = `try{var t=localStorage.getItem("${THEME_KEY}");if(t==="classic"||t==="midnight")document.documentElement.dataset.theme=t}catch(e){}`;
