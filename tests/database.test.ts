import { describe, expect, it } from "vitest";
import { db } from "@/lib/db";
import { audit } from "@/lib/audit";

describe("database integrity", () => {
  it("keeps the audit log append-only", async () => {
    const row = await db.auditLog.findFirstOrThrow({ select: { id: true } });
    await expect(db.$executeRaw`UPDATE audit_log SET action = 'tampered' WHERE id = ${row.id}::uuid`).rejects.toThrow();
    await expect(db.$executeRaw`DELETE FROM audit_log WHERE id = ${row.id}::uuid`).rejects.toThrow();
  });

  it("keeps the wallet ledger append-only", async () => {
    const row = await db.walletLedgerEntry.findFirstOrThrow({ select: { id: true } });
    await expect(db.$executeRaw`UPDATE wallet_ledger_entry SET amount = 1 WHERE id = ${row.id}::uuid`).rejects.toThrow();
    await expect(db.$executeRaw`DELETE FROM wallet_ledger_entry WHERE id = ${row.id}::uuid`).rejects.toThrow();
  });

  it("rejects a negative wallet balance", async () => {
    const w = await db.wallet.findFirstOrThrow({ select: { id: true } });
    await expect(db.wallet.update({ where: { id: w.id }, data: { balance: -1 } })).rejects.toThrow();
  });

  it("requires a job's salary range to be ordered", async () => {
    const job = await db.jobRequirement.findFirstOrThrow({ select: { id: true } });
    await expect(db.jobRequirement.update({ where: { id: job.id }, data: { salaryMin: 200, salaryMax: 100 } })).rejects.toThrow();
  });

  it("allows only one primary resume per candidate", async () => {
    const r = await db.resume.findFirstOrThrow({ where: { isPrimary: true, deletedAt: null } });
    await expect(
      db.resume.create({
        data: { candidateProfileId: r.candidateProfileId, label: "Duplicate primary", version: 99, originalFileName: "x.pdf", storageKey: `test/${crypto.randomUUID()}`, mimeType: "application/pdf", sizeBytes: 1000, sha256: "0".repeat(64), isPrimary: true },
      }),
    ).rejects.toThrow();
  });

  it("redacts secrets from audit metadata", async () => {
    const entityId = crypto.randomUUID();
    await audit({ actor: null, action: "test.redaction", entityType: "test", entityId, metadata: { password: "hunter2", apiToken: "abc", note: "kept" } });
    const row = await db.auditLog.findFirstOrThrow({ where: { entityId } });
    const text = JSON.stringify(row.metadata);
    expect(text).not.toContain("hunter2");
    expect(text).not.toContain("abc");
    expect(text).toContain("kept");
  });
});
