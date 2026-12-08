import Knock, { type FeedItem, type FeedStoreState } from "@knocklabs/client";
import { kindForWorkflowKey } from "~/lib/knock-workflows";
import type {
  FeedNotification,
  NotificationFeed,
  NotificationFeedConfig,
  NotificationFeedState,
} from "~/lib/notification-feed";
import type { NotificationData } from "~/lib/notifications";

// ─── Knock feed adapter (browser) ───
// The browser half of the only code that talks to Knock. One realtime socket
// per signed-in person; nothing polls (polling hit Knock's rate limit).

const PAGE_SIZE = 20;

function flatData(data: FeedItem["data"]): NotificationData {
  const flat: NotificationData = {};
  for (const [key, value] of Object.entries(data ?? {})) {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    ) {
      flat[key] = value;
    }
  }
  return flat;
}

function toNotification(item: FeedItem): FeedNotification {
  const actor = item.actors[0];
  const actorId = actor && "id" in actor ? Number(actor.id) : NaN;
  return {
    id: item.id,
    kind: kindForWorkflowKey(item.source.key),
    actor:
      actor && Number.isInteger(actorId)
        ? {
            id: actorId,
            name: "name" in actor && actor.name ? actor.name : null,
            avatarUrl: "avatar" in actor && actor.avatar ? actor.avatar : null,
          }
        : null,
    data: flatData(item.data),
    insertedAt: item.inserted_at,
    seenAt: item.seen_at,
    readAt: item.read_at,
  };
}

function toState(state: FeedStoreState): NotificationFeedState {
  return {
    notifications: state.items.map(toNotification),
    unseenCount: state.metadata.unseen_count,
    unreadCount: state.metadata.unread_count,
    hasMore: state.pageInfo.after !== null,
    loading: state.loading,
    loadingMore: state.networkStatus === "fetchMore",
  };
}

// Knock's mutations resolve with the error on a 4xx instead of throwing.
function reportFailure(action: string, result: unknown) {
  if (result instanceof Error) {
    console.error(`[notifications] could not ${action}`, result);
  }
}

export function knockNotificationFeed(
  config: NotificationFeedConfig
): NotificationFeed {
  const knock = new Knock(config.publicApiKey);
  knock.authenticate({ id: String(config.userId) }, config.userToken, {
    // Cadence identifies people from the server.
    identificationStrategy: "skip",
  });
  const feed = knock.feeds.initialize(config.feedChannelId, {
    page_size: PAGE_SIZE,
  });

  return {
    getState: () => toState(feed.getState()),
    subscribe(listener) {
      return feed.store.subscribe((state) => listener(toState(state)));
    },
    async open() {
      feed.listenForUpdates();
      await feed.fetch();
    },
    close() {
      feed.dispose();
      knock.teardown();
    },
    async fetchNextPage() {
      const { pageInfo, networkStatus } = feed.getState();
      if (!pageInfo.after) return;
      if (networkStatus === "loading" || networkStatus === "fetchMore") return;
      await feed.fetchNextPage();
    },
    async markRead(id) {
      // Only a loaded, unread item: Knock rejects a batch with no ids (422).
      const item = feed.getState().items.find((item) => item.id === id);
      if (!item || item.read_at !== null) return;
      reportFailure("mark read", await feed.markAsRead(item));
    },
    // The bulk channel update covers Notifications that haven't loaded yet.
    async markAllSeen() {
      reportFailure("mark all seen", await feed.markAllAsSeen());
    },
    async markAllRead() {
      reportFailure("mark all read", await feed.markAllAsRead());
    },
  };
}
