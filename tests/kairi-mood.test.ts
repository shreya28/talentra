import { describe, expect, it } from "vitest";
import { firstReaction, readUserMood, replyMood } from "@/lib/kairi/mood";

describe("Kairi reads the user's mood", () => {
  it.each([
    ["I'm so stressed about tomorrow's interview", "frustrated"],
    ["I didn't get the offer", "frustrated"],
    ["Got rejected again 😞", "frustrated"],
    ["I got the job!!", "milestone"],
    ["I cleared the interview round", "milestone"],
    ["Just accepted the offer 🎉", "milestone"],
    ["hahaha that's funny", "laughing"],
    ["lol", "laughing"],
    ["Hey Kairi", "greeting"],
    ["How do I write a summary for my resume?", "neutral"],
    ["This is a lost cause, I am stuck", "frustrated"],
  ])("%s → %s", (text, mood) => {
    expect(readUserMood(text)).toBe(mood);
  });

  it("bad news beats a mention of an offer", () => {
    expect(readUserMood("They said I was not selected for the offer")).toBe("frustrated");
  });
});

describe("Kairi's face follows the conversation", () => {
  it("comforts a frustrated user even if the AI picks something bouncy", () => {
    expect(replyMood("frustrated", "excited")).toEqual({ expression: "empathetic", celebrate: false });
    expect(replyMood("frustrated", "celebrating")).toEqual({ expression: "empathetic", celebrate: false });
    expect(replyMood("frustrated", "explaining").expression).toBe("explaining");
  });

  it("celebrates a milestone with confetti", () => {
    expect(replyMood("milestone", "happy")).toEqual({ expression: "celebrating", celebrate: true });
  });

  it("laughs along with a joke", () => {
    expect(replyMood("laughing", "happy").expression).toBe("laughing");
    expect(replyMood("laughing", "explaining").expression).toBe("explaining");
  });

  it("otherwise keeps the AI's mood", () => {
    expect(replyMood("neutral", "curious")).toEqual({ expression: "curious", celebrate: false });
    expect(replyMood("neutral", "celebrating")).toEqual({ expression: "celebrating", celebrate: true });
  });

  it("reacts first, then thinks", () => {
    expect(firstReaction("frustrated")).toBe("empathetic");
    expect(firstReaction("neutral")).toBeNull();
  });
});
