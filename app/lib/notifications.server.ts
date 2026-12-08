import { existsSync } from "node:fs";
import type { NotificationFeedConfig } from "~/lib/notification-feed";
import type { NotificationData, NotificationKind } from "~/lib/notifications";
import { knockNotifications } from "~/lib/notifications.knock.server";

export type { NotificationData, NotificationKind };

// ─── Notifications ───
// The server side of Notifications, in Cadence's own terms. Domain services
// take a `Notifications` port as a parameter (like `db` and `now`) and trigger
// a Notification kind after their write commits. Three adapters implement it:
// Knock (`notifications.knock.server.ts`; with `notification-feed.knock.ts` the
// only code that touches Knock),
// an in-memory fake for tests (`notifications.fake.server.ts`), and the no-op
// below, used when no Knock secret key is configured.

// The person a Notification is for or about. Adapters may use the profile to
// identify the person with the vendor as part of the trigger.
export type NotificationPerson = {
  id: number;
  name: string;
  email: string;
  avatarUrl: string | null;
};

export type NotificationTrigger = {
  kind: NotificationKind;
  recipients: NotificationPerson[];
  // null for Notifications that come from Cadence itself.
  actor: NotificationPerson | null;
  data: NotificationData;
  // One per domain event, e.g. `discussion-reply:<commentId>`.
  idempotencyKey: string;
};

export interface Notifications {
  trigger(notification: NotificationTrigger): Promise<void>;
  // Removes from every feed the Notifications triggered with this `commentId`
  // in their data.
  archiveForComment(commentId: number): Promise<void>;
  // A token that lets the browser read this person's Notification Feed, or
  // null when there is no feed to read (no vendor configured).
  signUserToken(userId: number): Promise<string | null>;
}

export function noopNotifications(
  log: (message: string) => void = console.info
): Notifications {
  return {
    async trigger(notification) {
      log(
        `[notifications] no Knock key; skipped ${notification.kind} to ${notification.recipients
          .map((r) => r.id)
          .join(", ")} (${notification.idempotencyKey})`
      );
    },
    async archiveForComment(commentId) {
      log(
        `[notifications] no Knock key; skipped archiving for comment ${commentId}`
      );
    },
    async signUserToken() {
      return null;
    },
  };
}

// Never lets a Notification failure fail the domain action that caused it.
export async function triggerSafely(
  notifications: Notifications,
  notification: NotificationTrigger
): Promise<void> {
  if (notification.recipients.length === 0) return;
  try {
    await notifications.trigger(notification);
  } catch (error) {
    console.error(
      `[notifications] ${notification.kind} failed (${notification.idempotencyKey})`,
      error
    );
  }
}

// Never lets an archive failure fail the comment deletion that caused it.
export async function archiveForCommentSafely(
  notifications: Notifications,
  commentId: number
): Promise<void> {
  try {
    await notifications.archiveForComment(commentId);
  } catch (error) {
    console.error(
      `[notifications] archiving for comment ${commentId} failed`,
      error
    );
  }
}

// Vite doesn't put non-VITE_ .env values on process.env, so load them here.
// A missing .env is fine: keyless dev runs on the no-op adapter.
let envFileLoaded = false;

export function loadKnockEnv() {
  if (
    !envFileLoaded &&
    !process.env.KNOCK_SECRET_API_KEY &&
    !process.env.KNOCK_API_KEY &&
    existsSync(".env")
  ) {
    process.loadEnvFile(".env");
    envFileLoaded = true;
  }
  return {
    secretApiKey:
      process.env.KNOCK_SECRET_API_KEY || process.env.KNOCK_API_KEY || null,
    signingKey: process.env.KNOCK_SIGNING_KEY || null,
    publicApiKey: process.env.KNOCK_PUBLIC_API_KEY || null,
    feedChannelId: process.env.KNOCK_FEED_CHANNEL_ID || null,
  };
}

let configured: Notifications | null = null;

// The adapter the app runs on: Knock when a secret key is set, else the no-op.
// Chosen on first use, not at import, so tests never need a .env.
export function getNotifications(): Notifications {
  if (!configured) {
    const env = loadKnockEnv();
    configured = env.secretApiKey
      ? knockNotifications({
          secretApiKey: env.secretApiKey,
          signingKey: env.signingKey,
        })
      : noopNotifications();
  }
  return configured;
}

// What the browser needs to open this person's Notification Feed, or null
// when there's no feed (keyless dev, or nobody selected).
export async function getNotificationFeedConfig(
  userId: number | null,
  notifications: Notifications = getNotifications()
): Promise<NotificationFeedConfig | null> {
  if (userId === null) return null;
  const { publicApiKey, feedChannelId } = loadKnockEnv();
  if (!publicApiKey || !feedChannelId) return null;
  try {
    const userToken = await notifications.signUserToken(userId);
    return userToken
      ? { publicApiKey, feedChannelId, userId, userToken }
      : null;
  } catch (error) {
    console.error("[notifications] could not sign a user token", error);
    return null;
  }
}
