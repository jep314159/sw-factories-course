import { and, eq } from "drizzle-orm";
import {
  courses,
  purchases,
  teamMembers,
  TeamMemberRole,
  UserRole,
  users,
} from "~/db/schema";
import {
  getPreferences,
  setPreference,
  type NotificationCategory,
  type Notifications,
} from "~/lib/notifications.server";
import { NOTIFICATION_CATEGORIES } from "~/lib/notifications";
import type { Db } from "~/lib/service.server";

// ─── Notification preference switches ───
// The switches on the Notifications card in /settings. Which ones a person
// sees follows what they are or have, not their role label alone. A switch
// that isn't shown keeps its default.

export type PreferenceSwitch = {
  category: NotificationCategory;
  enabled: boolean;
};

function shownCategories(db: Db, userId: number): NotificationCategory[] {
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) return [];
  const hasPurchase = !!db
    .select({ id: purchases.id })
    .from(purchases)
    .where(eq(purchases.userId, userId))
    .get();
  const isTeamAdmin = !!db
    .select({ id: teamMembers.id })
    .from(teamMembers)
    .where(
      and(
        eq(teamMembers.userId, userId),
        eq(teamMembers.role, TeamMemberRole.Admin)
      )
    )
    .get();
  const isInstructor = !!db
    .select({ id: courses.id })
    .from(courses)
    .where(eq(courses.instructorId, userId))
    .get();
  const shown: Record<NotificationCategory, boolean> = {
    "refund-request-updates": hasPurchase,
    "open-refund-requests": user.role === UserRole.Admin,
    "seat-claims": isTeamAdmin,
    enrollments: isInstructor,
    "discussion-questions": isInstructor,
    "discussion-replies": true,
  };
  return NOTIFICATION_CATEGORIES.filter((category) => shown[category]);
}

export async function listPreferenceSwitches(
  db: Db,
  notifications: Notifications,
  userId: number
): Promise<PreferenceSwitch[]> {
  const categories = shownCategories(db, userId);
  const preferences = await getPreferences(notifications, userId);
  return categories.map((category) => ({
    category,
    enabled: preferences[category].feed,
  }));
}

// Saves one switch. Only a switch the person is shown can be saved.
export async function savePreferenceSwitch(
  db: Db,
  notifications: Notifications,
  userId: number,
  category: NotificationCategory,
  enabled: boolean
): Promise<void> {
  if (!shownCategories(db, userId).includes(category)) {
    throw new Error(`Category ${category} isn't shown to user ${userId}`);
  }
  await setPreference(notifications, userId, category, "feed", enabled);
}
