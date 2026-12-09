import "server-only";
import { db, type Tx } from "@/lib/db";
import type { Role } from "@/lib/auth/permissions";

type AuditInput = {
  actor?: { id: string; role: Role } | null;
  action: string; // verb.noun, e.g. "application.status_changed"
  entityType: string;
  entityId?: string | null;
  outcome?: "success" | "denied" | "failure";
  metadata?: Record<string, unknown>;
  ip?: string | null;
};

const REDACT = /pass(word)?|token|secret|otp|card|cvv|account_?number|ifsc/i;

function scrub(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(scrub);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, REDACT.test(k) ? "[redacted]" : scrub(v)]),
    );
  }
  return value;
}

/** Writes an audit record. Pass `tx` to make the audit row part of the same transaction. */
export async function audit(input: AuditInput, tx?: Tx) {
  const client = tx ?? db;
  await client.auditLog.create({
    data: {
      actorId: input.actor?.id ?? null,
      actorRole: input.actor?.role ?? null,
      action: input.action,
      entityType: input.entityType,
      entityId: input.entityId ?? null,
      outcome: input.outcome ?? "success",
      metadata: input.metadata ? (scrub(input.metadata) as object) : undefined,
      ipAddress: input.ip ?? null,
    },
  });
}
