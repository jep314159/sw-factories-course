import type {
  Notifications,
  NotificationTrigger,
} from "~/lib/notifications.server";

// In-memory Notifications adapter for tests: records what was triggered.
export function fakeNotifications(
  options: { failWith?: Error } = {}
): Notifications & { triggers: NotificationTrigger[] } {
  const triggers: NotificationTrigger[] = [];
  return {
    triggers,
    async trigger(notification) {
      if (options.failWith) throw options.failWith;
      triggers.push(notification);
    },
    async signUserToken(userId) {
      return `fake-token-${userId}`;
    },
  };
}
