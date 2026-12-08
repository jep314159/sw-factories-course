import { existsSync } from "node:fs";
import type { NotificationFeedConfig } from "~/lib/notification-feed";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationData,
  type NotificationKind,
  type NotificationPreferences,
} from "~/lib/notifications";
import { knockNotifications } from "~/lib/notifications.knock.server";
import { getDatabaseInstanceId } from "~/lib/database-instance.server";
import type { Db } from "~/lib/service.server";

export type { NotificationData, NotificationKind };
export type {
  NotificationCategory,
  NotificationChannel,
  NotificationPreferences,
};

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
  // One per domain event; see `notificationKey`.
  idempotencyKey: string;
};

// The comment whose Notifications to archive. Comment ids restart when the
// database is reseeded, so the database instance id tells them apart.
export type CommentRef = { instanceId: string; commentId: number };

// The idempotency key for one domain event, e.g.
// `<instanceId>:discussion-reply:<commentId>`. The database instance id keeps
// keys from a reseeded database apart from the old one's in a shared vendor.
export function notificationKey(
  db: Db,
  kind: NotificationKind,
  eventId: number
): string {
  return `${getDatabaseInstanceId(db)}:${kind}:${eventId}`;
}

export interface Notifications {
  trigger(notification: NotificationTrigger): Promise<void>;
  // Removes from every feed the Notifications triggered with this
  // `instanceId` and `commentId` in their data.
  archiveForComment(comment: CommentRef): Promise<void>;
  // Archives every Notification already in these people's feeds.
  archiveFeeds(userIds: number[]): Promise<void>;
  // A token that lets the browser read this person's Notification Feed, or
  // null when there is no feed to read (no vendor configured).
  signUserToken(userId: number): Promise<string | null>;
  // Creates or updates the person with the vendor. Role is never sent.
  identifyUser(person: NotificationPerson): Promise<void>;
  // The preferences stored for the person, or null when they have none yet.
  // Categories they never set are left out.
  readPreferences(userId: number): Promise<StoredPreferences | null>;
  // Replaces the person's stored preferences with these.
  writePreferences(userId: number, preferences: StoredPreferences): Promise<void>;
}

export type StoredPreferences = Partial<
  Record<NotificationCategory, Partial<Record<NotificationChannel, boolean>>>
>;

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
    async archiveForComment({ commentId }) {
      log(
        `[notifications] no Knock key; skipped archiving for comment ${commentId}`
      );
    },
    async archiveFeeds(userIds) {
      log(
        `[notifications] no Knock key; skipped archiving the feeds of ${userIds.length} users`
      );
    },
    async signUserToken() {
      return null;
    },
    async identifyUser(person) {
      log(`[notifications] no Knock key; skipped syncing user ${person.id}`);
    },
    async readPreferences() {
      return null;
    },
    async writePreferences() {},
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

// ─── User sync and preferences ───

// Identifies the person, then gives them the default preferences unless they
// already have some. Safe to run again: existing preferences are left alone.
export async function syncUser(
  notifications: Notifications,
  person: NotificationPerson
): Promise<void> {
  await notifications.identifyUser(person);
  const stored = await notifications.readPreferences(person.id);
  if (stored === null) {
    await notifications.writePreferences(
      person.id,
      DEFAULT_NOTIFICATION_PREFERENCES
    );
  }
}

// Never lets a failed sync fail the action that caused it.
export async function syncUserSafely(
  notifications: Notifications,
  person: NotificationPerson
): Promise<void> {
  try {
    await syncUser(notifications, person);
  } catch (error) {
    console.error(`[notifications] syncing user ${person.id} failed`, error);
  }
}

// The person's full preference set; anything never set shows its default.
export async function getPreferences(
  notifications: Notifications,
  userId: number
): Promise<NotificationPreferences> {
  const stored = (await notifications.readPreferences(userId)) ?? {};
  const preferences = { ...DEFAULT_NOTIFICATION_PREFERENCES };
  for (const category of Object.keys(preferences) as NotificationCategory[]) {
    preferences[category] = { ...preferences[category], ...stored[category] };
  }
  return preferences;
}

// Turns one category × channel on or off. Writing replaces the whole stored
// set, so read it first and merge the one change in. A person with no set yet
// starts from the defaults, so the change doesn't skip them.
export async function setPreference(
  notifications: Notifications,
  userId: number,
  category: NotificationCategory,
  channel: NotificationChannel,
  enabled: boolean
): Promise<void> {
  const stored: StoredPreferences =
    (await notifications.readPreferences(userId)) ??
    DEFAULT_NOTIFICATION_PREFERENCES;
  await notifications.writePreferences(userId, {
    ...stored,
    [category]: { ...stored[category], [channel]: enabled },
  });
}

// Never lets an archive failure fail the comment deletion that caused it.
export async function archiveForCommentSafely(
  notifications: Notifications,
  comment: CommentRef
): Promise<void> {
  try {
    await notifications.archiveForComment(comment);
  } catch (error) {
    console.error(
      `[notifications] archiving for comment ${comment.commentId} failed`,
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
          feedChannelId: env.feedChannelId,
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
