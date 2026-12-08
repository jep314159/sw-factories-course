import type {
  Notifications,
  NotificationTrigger,
} from "~/lib/notifications.server";

// In-memory Notifications adapter for tests: records what was triggered and
// the comment ids whose Notifications were archived.
export function fakeNotifications(
  options: { failWith?: Error } = {}
): Notifications & { triggers: NotificationTrigger[]; archives: number[] } {
  const triggers: NotificationTrigger[] = [];
  const archives: number[] = [];
  return {
    triggers,
    archives,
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
