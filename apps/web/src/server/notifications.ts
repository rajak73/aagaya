import { and, count, desc, eq, inArray, isNull, lt, notifications, sql, users, type DbOrTx } from "@aagaya/db";
import type { MarkReadBody, NotificationsPageDTO, OutboxItemDTO, UserDTO } from "@/lib/contracts";
import { toNotificationDTO, toOutboxItemDTO } from "./dto";

export const NOTIFICATIONS_PAGE_SIZE = 20;
const OUTBOX_LIMIT = 100;

const inbox = (userId: string) => and(eq(notifications.userId, userId), eq(notifications.channel, "inapp"));

export async function unreadCount(db: DbOrTx, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(notifications)
    .where(and(inbox(userId), isNull(notifications.readAt)));
  return row?.n ?? 0;
}

/** GET /api/notifications: the in-app inbox, newest first, keyset-paginated by id. */
export async function listNotifications(
  db: DbOrTx,
  user: UserDTO,
  cursor: number | null,
): Promise<NotificationsPageDTO> {
  const [rows, unread] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(and(inbox(user.id), cursor !== null ? lt(notifications.id, cursor) : undefined))
      .orderBy(desc(notifications.id))
      .limit(NOTIFICATIONS_PAGE_SIZE + 1),
    unreadCount(db, user.id),
  ]);
  const page = rows.slice(0, NOTIFICATIONS_PAGE_SIZE);
  return {
    notifications: page.map(toNotificationDTO),
    unreadCount: unread,
    nextCursor: rows.length > NOTIFICATIONS_PAGE_SIZE ? page[page.length - 1]!.id : null,
  };
}

/** POST /api/notifications/read. Ids that aren't the caller's in-app notifications are ignored. */
export async function markRead(db: DbOrTx, user: UserDTO, body: MarkReadBody): Promise<number> {
  await db
    .update(notifications)
    .set({ readAt: sql`now()` })
    .where(and(inbox(user.id), isNull(notifications.readAt), "ids" in body ? inArray(notifications.id, body.ids) : undefined));
  return unreadCount(db, user.id);
}

/** GET /api/dev/outbox: every channel's latest messages, for checking alerts locally. */
export async function listOutbox(db: DbOrTx): Promise<OutboxItemDTO[]> {
  const rows = await db
    .select({ n: notifications, phone: users.phone })
    .from(notifications)
    .leftJoin(users, eq(users.id, notifications.userId))
    .orderBy(desc(notifications.id))
    .limit(OUTBOX_LIMIT);
  return rows.map((r) => toOutboxItemDTO(r.n, r.phone));
}
