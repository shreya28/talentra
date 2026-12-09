import { randomBytes } from "node:crypto";

export function slugify(input: string) {
  return input
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200);
}

/** Slug with a short random suffix, for user-generated titles that may collide. */
export function uniqueSlug(input: string) {
  return `${slugify(input) || "item"}-${randomBytes(3).toString("hex")}`;
}
