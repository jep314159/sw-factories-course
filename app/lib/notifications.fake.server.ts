import type {
  CommentRef,
  NotificationPerson,
  Notifications,
  NotificationTrigger,
  StoredPreferences,
} from "~/lib/notifications.server";

// In-memory Notifications adapter for tests: records what was triggered, the
// comments whose Notifications were archived, each feed archive, who was identified and each
// preference write. `preferences` is the stored set per user; seed it to give
// a user existing preferences.
export function fakeNotifications(
  options: { failWith?: Error } = {}
): Notifications & {
  triggers: NotificationTrigger[];
  archives: CommentRef[];
  feedArchives: number[][];
  identified: NotificationPerson[];
  preferences: Map<number, StoredPreferences>;
  preferenceWrites: { userId: number; preferences: StoredPreferences }[];
} {
  const triggers: NotificationTrigger[] = [];
  const archives: CommentRef[] = [];
  const feedArchives: number[][] = [];
  const identified: NotificationPerson[] = [];
  const preferences = new Map<number, StoredPreferences>();
  const preferenceWrites: {
    userId: number;
    preferences: StoredPreferences;
  }[] = [];
  return {
    triggers,
    archives,
    feedArchives,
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
    async archiveForComment(comment) {
      if (options.failWith) throw options.failWith;
      archives.push(comment);
    },
    async archiveFeeds(userIds) {
      if (options.failWith) throw options.failWith;
      feedArchives.push(userIds);
    },
    async signUserToken(userId) {
      return `fake-token-${userId}`;
    },
  };
}
