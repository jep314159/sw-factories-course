import Knock, { signUserToken } from "@knocklabs/node";
import {
  KNOCK_CATEGORIES,
  KNOCK_CHANNEL_TYPES,
  KNOCK_WORKFLOWS,
} from "~/lib/knock-workflows";
import type {
  NotificationCategory,
  NotificationChannel,
  NotificationPerson,
  Notifications,
  StoredPreferences,
} from "~/lib/notifications.server";

// ─── Knock adapter ───
// The server half of the only code that talks to Knock. Notification kinds map
// to workflow keys through `KNOCK_WORKFLOWS`.

const USER_TOKEN_LIFETIME_SECONDS = 60 * 60;

function toKnockUser(person: NotificationPerson) {
  return {
    id: String(person.id),
    name: person.name,
    email: person.email,
    ...(person.avatarUrl ? { avatar: person.avatarUrl } : {}),
  };
}

const PREFERENCE_SET = "default";

type KnockPreferenceSet = Awaited<
  ReturnType<Knock["users"]["getPreferences"]>
>;
type KnockCategorySetting = NonNullable<
  KnockPreferenceSet["categories"]
>[string];

// Reads Cadence's categories out of a Knock preference set. A bare boolean
// covers every channel; anything Knock has but Cadence doesn't name is skipped.
function fromKnockPreferences(set: KnockPreferenceSet): StoredPreferences {
  const stored: StoredPreferences = {};
  for (const [category, knockCategory] of Object.entries(KNOCK_CATEGORIES)) {
    const setting = set.categories?.[knockCategory];
    if (setting === undefined || setting === null) continue;
    const channels: Partial<Record<NotificationChannel, boolean>> = {};
    for (const [channel, channelType] of Object.entries(KNOCK_CHANNEL_TYPES)) {
      const value =
        typeof setting === "boolean"
          ? setting
          : setting.channel_types?.[channelType];
      if (typeof value === "boolean") {
        channels[channel as NotificationChannel] = value;
      }
    }
    stored[category as NotificationCategory] = channels;
  }
  return stored;
}

function toKnockCategories(preferences: StoredPreferences) {
  const categories: Record<string, KnockCategorySetting> = {};
  for (const [category, channels] of Object.entries(preferences)) {
    const channelTypes: Record<string, boolean> = {};
    for (const [channel, enabled] of Object.entries(channels)) {
      channelTypes[KNOCK_CHANNEL_TYPES[channel as NotificationChannel]] = enabled;
    }
    categories[KNOCK_CATEGORIES[category as NotificationCategory]] = {
      channel_types: channelTypes,
    };
  }
  return categories;
}

function hasNoPreferences(set: KnockPreferenceSet) {
  return !set.categories && !set.workflows && !set.channel_types && !set.channels;
}

export function knockNotifications(options: {
  secretApiKey: string;
  signingKey: string | null;
  feedChannelId: string | null;
}): Notifications {
  const knock = new Knock({ apiKey: options.secretApiKey });

  // Knock answers 404 for a user it has never seen.
  async function readKnockPreferences(userId: number) {
    try {
      return await knock.users.getPreferences(String(userId), PREFERENCE_SET);
    } catch (error) {
      if (error instanceof Knock.NotFoundError) return null;
      throw error;
    }
  }

  return {
    async trigger(notification) {
      await knock.workflows.trigger(
        KNOCK_WORKFLOWS[notification.kind].key,
        {
          // Inline people so Knock has a current name and avatar for each.
          recipients: notification.recipients.map(toKnockUser),
          actor: notification.actor ? toKnockUser(notification.actor) : null,
          data: notification.data,
        },
        { idempotencyKey: notification.idempotencyKey }
      );
    },
    async identifyUser(person) {
      const { id, ...profile } = toKnockUser(person);
      // Sent as null so a removed avatar is cleared in Knock too.
      await knock.users.update(id, { avatar: null, ...profile });
    },
    async readPreferences(userId) {
      const set = await readKnockPreferences(userId);
      return set === null || hasNoPreferences(set)
        ? null
        : fromKnockPreferences(set);
    },
    async writePreferences(userId, preferences) {
      // Knock replaces the whole set, so keep what Cadence doesn't manage.
      const existing = await readKnockPreferences(userId);
      await knock.users.setPreferences(String(userId), PREFERENCE_SET, {
        categories: {
          ...existing?.categories,
          ...toKnockCategories(preferences),
        },
        workflows: existing?.workflows ?? null,
        channel_types: existing?.channel_types ?? null,
        channels: existing?.channels ?? null,
      });
    },
    async archiveForComment({ instanceId, commentId }) {
      // Trigger data matching is type-sensitive, so commentId stays a number.
      const messageIds: string[] = [];
      for await (const message of knock.messages.list({
        trigger_data: JSON.stringify({ instanceId, commentId }),
        page_size: 50,
      })) {
        messageIds.push(message.id);
      }
      for (const messageId of messageIds) {
        await knock.messages.archive(messageId);
      }
    },
    async archiveFeeds(userIds) {
      if (userIds.length === 0) return;
      if (!options.feedChannelId) {
        throw new Error("KNOCK_FEED_CHANNEL_ID is not set");
      }
      // Runs asynchronously in Knock; older_than spares anything new.
      await knock.channels.bulk.updateMessageStatus(
        options.feedChannelId,
        "archive",
        {
          recipient_ids: userIds.map(String),
          older_than: new Date().toISOString(),
        }
      );
    },
    async signUserToken(userId) {
      if (!options.signingKey) return null;
      return signUserToken(String(userId), {
        signingKey: options.signingKey,
        expiresInSeconds: USER_TOKEN_LIFETIME_SECONDS,
      });
    },
  };
}
