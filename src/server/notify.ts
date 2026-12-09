import "server-only";
import type { Tx } from "@/lib/db";

type NotifyInput = { userIds: string[]; type: string; title: string; body: string; link?: string };

/**
 * Creates in-app notifications (with a pending in_app delivery row) in the caller's transaction.
 * Email/SMS delivery is handled by a background worker via provider adapters (not yet configured):
 * those channels are never marked "sent" until a real provider confirms.
 */
export async function notify(tx: Tx, input: NotifyInput) {
  const ids = [...new Set(input.userIds)];
  for (const userId of ids) {
    const n = await tx.notification.create({
      data: { userId, type: input.type, title: input.title, body: input.body, link: input.link },
      select: { id: true },
    });
    await tx.notificationDelivery.create({ data: { notificationId: n.id, channel: "in_app", status: "delivered", attemptedAt: new Date() } });
  }
}
