import { describe, expect, it } from "vitest";
import { displayValue, formatBytes, isHidden, isPlausibleTableName, parseComment, parseLatency } from "@/lib/hackathon/catalog";

describe("hackathon explorer: catalogue comments", () => {
  it("separates prose from tags", () => {
    const r = parseComment("Login email, lower case. e.g. a@b.in {class:personal, mask:email, retain:account_life}");
    expect(r.text).toBe("Login email, lower case. e.g. a@b.in");
    expect(r.tags).toEqual({ class: "personal", mask: "email", retain: "account_life" });
  });

  it("keeps JSON examples in the prose", () => {
    const r = parseComment('Filters as JSON, e.g. {"city_id": 12} {class:internal, mask:none}');
    expect(r.text).toBe('Filters as JSON, e.g. {"city_id": 12}');
    expect(r.tags).toEqual({ class: "internal", mask: "none" });
  });

  it("handles a missing comment", () => {
    expect(parseComment(null)).toEqual({ text: "", tags: {} });
  });
});

describe("hackathon explorer: hiding classified columns", () => {
  it.each([
    [{ class: "personal", mask: "none" }, true],
    [{ class: "sensitive", mask: "none_hashed" }, true],
    [{ class: "confidential", mask: "range" }, true],
    [{ class: "internal", mask: "redact" }, true],
    [{ class: "internal", mask: "none" }, false],
    [{ class: "public" }, false],
    [{}, false],
  ])("isHidden(%o) is %s", (tags, hidden) => {
    expect(isHidden(tags)).toBe(hidden);
  });

  it("never shows a hidden value, even when one is passed", () => {
    expect(displayValue("priya@example.in", true, "email")).toBe("hidden (email)");
    expect(displayValue(undefined, true)).toBe("hidden (classified)");
  });

  it("shows nulls, objects and long text safely", () => {
    expect(displayValue(null, false)).toBe("NULL");
    expect(displayValue({ a: 1 }, false)).toBe('{"a":1}');
    expect(displayValue("x".repeat(200), false)).toHaveLength(121);
  });
});

describe("hackathon explorer: input checks", () => {
  it.each(["job_application", "an_fact_application", "t1"])("accepts %s", (n) => expect(isPlausibleTableName(n)).toBe(true));
  it.each(["", "Job", "a;drop table x", "a b", '"x"', "1abc", "x".repeat(64)])("rejects %j", (n) =>
    expect(isPlausibleTableName(n)).toBe(false),
  );
});

describe("hackathon explorer: benchmark evidence", () => {
  const md = [
    "| Query | Module | Kind | What it does | Runs | p50 ms | p95 ms | p99 ms | Target p95 | Met |",
    "|---|---|---|---|---|---|---|---|---|---|",
    "| Q01 | M03 | performance | Job search | 30 | 5.3 | 18.5 | 23.3 | 300 | yes |",
    "| Q04 | M03 | functional | My applications | 30 | 8.6 | 14.6 | 20.1 | — | — |",
    "| Q99 | M03 | broken | Not a number | 30 | x | y | z | — | — |",
  ].join("\n");

  it("reads the results table", () => {
    expect(parseLatency(md)).toEqual([
      { query: "Q01", module: "M03", kind: "performance", description: "Job search", p50: 5.3, p95: 18.5, target: 300, met: true },
      { query: "Q04", module: "M03", kind: "functional", description: "My applications", p50: 8.6, p95: 14.6, target: null, met: null },
    ]);
  });

  it("formats sizes", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(14 * 1024 ** 3)).toBe("14.0 GB");
  });
});
