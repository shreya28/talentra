import "server-only";
import { hash, verify } from "@node-rs/argon2";

// OWASP-recommended argon2id parameters (19 MiB, t=2, p=1).
const OPTIONS = { memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export function hashPassword(plain: string) {
  return hash(plain, OPTIONS);
}

export async function verifyPassword(passwordHash: string, plain: string) {
  try {
    return await verify(passwordHash, plain);
  } catch {
    return false;
  }
}

/** Used to keep login timing uniform when the account does not exist. */
let dummyHash: Promise<string> | null = null;
export function getDummyHash() {
  dummyHash ??= hashPassword("talentra-timing-equaliser");
  return dummyHash;
}
