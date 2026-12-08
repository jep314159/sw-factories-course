import type {
  NotificationPerson,
  Notifications,
  NotificationTrigger,
  StoredPreferences,
} from "~/lib/notifications.server";

// In-memory Notifications adapter for tests: records what was triggered, the
// comment ids whose Notifications were archived, who was identified and each
// preference write. `preferences` is the stored set per user; seed it to give
// a user existing preferences.
export function fakeNotifications(
  options: { failWith?: Error } = {}
): Notifications & {
  triggers: NotificationTrigger[];
  archives: number[];
  identified: NotificationPerson[];
  preferences: Map<number, StoredPreferences>;
  preferenceWrites: { userId: number; preferences: StoredPreferences }[];
} {
  const triggers: NotificationTrigger[] = [];
  const archives: number[] = [];
  const identified: NotificationPerson[] = [];
  const preferences = new Map<number, StoredPreferences>();
  const preferenceWrites: {
    userId: number;
    preferences: StoredPreferences;
  }[] = [];
  return {
    triggers,
    archives,
    identified,
    preferences,
    preferenceWrites,
    async identifyUser(person) {
      if (options.failWith) throw options.failWith;
      identified.push(person);
    },
    async readPreferences(userId) {
      if (options.failWith) throw options.failWith;
      return preferences.get(userId) ?? null;
    },
    async writePreferences(userId, written) {
      if (options.failWith) throw options.failWith;
      preferences.set(userId, written);
      preferenceWrites.push({ userId, preferences: written });
    },
    async trigger(notification) {
      if (options.failWith) throw options.failWith;
      triggers.push(notification);
    },
    async archiveForComment(commentId) {
      if (options.failWith) throw options.failWith;
      archives.push(commentId);
    },
    async signUserToken(userId) {
      return `fake-token-${userId}`;
    },
  };
}
