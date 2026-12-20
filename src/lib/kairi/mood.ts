import type { KairiExpression } from "@/components/kairi/kairi-character";

/**
 * What the user's own message tells Kairi about how they feel. Kairi's face follows the conversation:
 * the AI picks a mood for each reply, and these simple, explainable rules make sure that mood fits
 * what the person just said (no comforting face for good news, no party for a rejection).
 */
export type UserMood = "frustrated" | "milestone" | "laughing" | "greeting" | "neutral";

const FRUSTRATED =
  /\b(frustrat\w*|stress\w*|anxious|anxiety|worried|worry|nervous|scared|sad|upset|tired|exhausted|overwhelm\w*|stuck|confus\w*|lost|hopeless|demotivat\w*|give up|burn(?:ed|t)? ?out|reject\w*|ghosted|laid off|fired|failed|not selected|didn'?t (?:get|make|clear|pass)|no (?:reply|response|callback))\b|😞|😢|😭|😔|😩|😫/i;
const MILESTONE =
  /\b(got (?:the |an? |my )?(?:job|offer|internship|role|position)|got (?:hired|selected|placed|shortlisted|promoted)|i(?:'m| am| was| got) (?:hired|selected|placed|shortlisted|promoted)|offer letter|accepted (?:the |an? )?offer|cleared (?:the |my )?(?:interview|round)|passed (?:the |my )?(?:interview|round|exam|test)|finally did it|first job|new job)\b|🎉|🥳/i;
const LAUGHING = /\b(ha(?:ha)+|he(?:he)+|lol+|lmao|rofl)\b|😂|🤣|😆|😹/i;
const GREETING = /^\s*(hi+|hey+|hello+|hiya|yo|good (?:morning|afternoon|evening)|namaste|vanakkam)\b/i;

export function readUserMood(text: string): UserMood {
  // Bad news wins: "I didn't get the offer" mentions an offer but is not a celebration.
  if (FRUSTRATED.test(text)) return "frustrated";
  if (MILESTONE.test(text)) return "milestone";
  if (LAUGHING.test(text)) return "laughing";
  if (GREETING.test(text)) return "greeting";
  return "neutral";
}

/** Kairi's face while she reads the message, before she starts thinking. */
export function firstReaction(mood: UserMood): KairiExpression | null {
  switch (mood) {
    case "frustrated":
      return "empathetic";
    case "milestone":
      return "surprised";
    case "laughing":
      return "laughing";
    default:
      return null;
  }
}

/**
 * Kairi's face for the reply: the AI's mood, adjusted so it always fits the user's message.
 * Also says whether to throw confetti.
 */
export function replyMood(user: UserMood, ai: KairiExpression): { expression: KairiExpression; celebrate: boolean } {
  if (user === "frustrated") {
    // Comfort first. A gentle smile is fine; anything bouncy is not.
    const ok = ai === "empathetic" || ai === "happy" || ai === "explaining";
    return { expression: ok ? ai : "empathetic", celebrate: false };
  }
  if (user === "milestone" && ai !== "empathetic") return { expression: "celebrating", celebrate: true };
  if (user === "laughing" && (ai === "happy" || ai === "excited")) return { expression: "laughing", celebrate: false };
  return { expression: ai, celebrate: ai === "celebrating" };
}

/** Big moments fade back to a calm smile after a while, so Kairi never looks stuck mid-party. */
export function settles(e: KairiExpression): boolean {
  return e === "celebrating" || e === "laughing" || e === "surprised" || e === "excited";
}

/** A tiny reaction shown on Kairi's message bubble. */
export const REACTION_EMOJI: Partial<Record<KairiExpression, string>> = {
  celebrating: "🎉",
  excited: "✨",
  laughing: "😄",
  empathetic: "💗",
  curious: "🤔",
};
