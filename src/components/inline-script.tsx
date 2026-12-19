"use client";

/**
 * A script that runs once while the HTML is parsed (before first paint) and is inert on the client,
 * so React does not warn about rendering <script>. Pattern from the Next.js "Preventing Flash" guide.
 */
export function InlineScript({ html }: { html: string }) {
  return (
    <script
      type={typeof window === "undefined" ? "text/javascript" : "text/plain"}
      suppressHydrationWarning
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
