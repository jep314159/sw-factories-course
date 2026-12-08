import { eq } from "drizzle-orm";
import { UserRole, users } from "~/db/schema";
import { DEFAULT_NOTIFICATION_PREFERENCES } from "~/lib/notifications";
import {
  syncUser,
  syncUserSafely,
  type NotificationPerson,
  type Notifications,
} from "~/lib/notifications.server";
import type { Db } from "~/lib/service.server";

// ─── Users ───
// Creating and editing users. Each change that alters what Notifications show
// about a person (name, email, avatar) syncs them through the Notifications
// port after the write. A failed sync is logged and never fails the change.

// The person as Notifications know them.
export function toPerson(user: typeof users.$inferSelect): NotificationPerson {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    avatarUrl: user.avatarUrl,
  };
}

export function getUserByEmail(db: Db, email: string) {
  return db.select().from(users).where(eq(users.email, email)).get();
}

// Signs someone up as a Student. An email that already has an account signs
// into that account instead.
export async function signUp(
  db: Db,
  notifications: Notifications,
  details: { name: string; email: string }
): Promise<{ userId: number; created: boolean }> {
  const existing = getUserByEmail(db, details.email);
  if (existing) return { userId: existing.id, created: false };

  const user = db
    .insert(users)
    .values({ ...details, role: UserRole.Student, avatarUrl: null })
    .returning()
    .get();
  await syncUserSafely(notifications, toPerson(user));
  return { userId: user.id, created: true };
}

// Saves a person's own profile. Only a name change reaches Notifications.
export async function updateProfile(
  db: Db,
  notifications: Notifications,
  userId: number,
  details: { name: string; bio: string | null }
): Promise<void> {
  const before = db.select().from(users).where(eq(users.id, userId)).get();
  const user = db
    .update(users)
    .set(details)
    .where(eq(users.id, userId))
    .returning()
    .get();
  if (user && before?.name !== user.name) {
    await syncUserSafely(notifications, toPerson(user));
  }
}

// A Platform Admin's edit to someone's name or email.
export async function adminUpdateUser(
  db: Db,
  notifications: Notifications,
  userId: number,
  details: { name: string; email: string }
): Promise<void> {
  const user = db
    .update(users)
    .set(details)
    .where(eq(users.id, userId))
    .returning()
    .get();
  if (user) await syncUserSafely(notifications, toPerson(user));
}

// Syncs every user, one at a time; a failure is logged and the rest carry on.
// Used by the seed and the backfill script, and safe to run again.
export async function syncAllUsers(
  db: Db,
  notifications: Notifications
): Promise<{ synced: number; failed: number }> {
  let synced = 0;
  let failed = 0;
  for (const user of db.select().from(users).orderBy(users.id).all()) {
    try {
      await syncUser(notifications, toPerson(user));
      synced++;
    } catch (error) {
      failed++;
      console.error(`[notifications] syncing user ${user.id} failed`, error);
    }
  }
  return { synced, failed };
}

// Seed only. A reseed restarts user ids while the vendor keeps the old users'
// preferences and feeds, so a new user would inherit the old user's with the
// same id. Overwrites everyone's preferences with the defaults and archives
// their feeds; failures are logged, never thrown.
export async function resetAllUsersNotifications(
  db: Db,
  notifications: Notifications
): Promise<void> {
  const userIds = db
    .select({ id: users.id })
    .from(users)
    .orderBy(users.id)
    .all()
    .map((user) => user.id);
  for (const userId of userIds) {
    try {
      await notifications.writePreferences(
        userId,
        DEFAULT_NOTIFICATION_PREFERENCES
      );
    } catch (error) {
      console.error(
        `[notifications] resetting preferences for user ${userId} failed`,
        error
      );
    }
  }
  try {
    await notifications.archiveFeeds(userIds);
  } catch (error) {
    console.error(
      "[notifications] archiving the seeded users' feeds failed",
      error
    );
  }
}
