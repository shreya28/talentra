import { createHash, randomBytes } from "node:crypto";

export const SESSION_COOKIE = "talentra_session";
export const DEVICE_COOKIE = "talentra_device";
export const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days, sliding

export function newOpaqueToken() {
  return randomBytes(32).toString("base64url");
}

export function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}
