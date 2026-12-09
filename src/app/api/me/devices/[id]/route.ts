import type { NextRequest } from "next/server";
import { ok, route } from "@/lib/api/handler";
import { ApiError, notFound } from "@/lib/api/errors";
import { audit } from "@/lib/audit";
import { requireUser } from "@/lib/auth/session";
import { db } from "@/lib/db";

/** Remove one of the caller's devices and end all its sessions, freeing a device slot. */
export const DELETE = route<{ id: string }>(async (_req: NextRequest, ctx) => {
  const user = await requireUser();
  const { id } = await ctx.params;
  const current = await db.session.findUnique({ where: { id: user.sessionId }, select: { deviceId: true } });
  if (current?.deviceId === id) throw new ApiError("BAD_REQUEST", "You can't remove the device you're using. Sign out instead.");

  await db.$transaction(async (tx) => {
    // Removing a device deletes the record so the slot is freed; a future sign-in from it re-registers.
    const device = await tx.device.findFirst({ where: { id, userId: user.id, revokedAt: null }, select: { id: true } });
    if (!device) throw notFound("Device");
    await tx.session.updateMany({ where: { deviceId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.device.delete({ where: { id } });
    await audit({ actor: user, action: "device.removed", entityType: "device", entityId: id, metadata: { by: "self" } }, tx);
  });
  return ok({ removed: true });
});
