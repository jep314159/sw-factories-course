import type { NotificationData, NotificationKind } from "~/lib/notifications";

// ─── Notification Feed (browser) ───
// The port feed components use to read the signed-in person's Notification
// Feed. `notification-feed.knock.ts` implements it against Knock's realtime
// feed; `emptyNotificationFeed` stands in when there is no feed (keyless dev).

export type FeedNotification = {
  id: string;
  kind: NotificationKind | null;
  actor: { id: number; name: string | null; avatarUrl: string | null } | null;
  data: NotificationData;
  insertedAt: string;
  seenAt: string | null;
  readAt: string | null;
};

export type NotificationFeedState = {
  // Newest first.
  notifications: FeedNotification[];
  unseenCount: number;
  unreadCount: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
};

export interface NotificationFeed {
  getState(): NotificationFeedState;
  // Called with every change, including Notifications arriving live.
  subscribe(listener: (state: NotificationFeedState) => void): () => void;
  // Loads the first page and starts listening for live updates.
  open(): Promise<void>;
  close(): void;
  // Loads the next, older page; does nothing when there are no more.
  fetchNextPage(): Promise<void>;
  markRead(id: string): Promise<void>;
  // Cover every Notification, loaded or not. Seen is not read: opening the
  // popover marks all seen, which clears the badge but leaves rows unread.
  markAllSeen(): Promise<void>;
  markAllRead(): Promise<void>;
}

// What the server hands the browser to open a feed (see the app loader).
export type NotificationFeedConfig = {
  publicApiKey: string;
  feedChannelId: string;
  userId: number;
  userToken: string;
};

export const EMPTY_FEED_STATE: NotificationFeedState = {
  notifications: [],
  unseenCount: 0,
  unreadCount: 0,
  hasMore: false,
  loading: false,
  loadingMore: false,
};

export function emptyNotificationFeed(): NotificationFeed {
  return {
    getState: () => EMPTY_FEED_STATE,
    subscribe: () => () => {},
    open: async () => {},
    close: () => {},
    fetchNextPage: async () => {},
    markRead: async () => {},
    markAllSeen: async () => {},
    markAllRead: async () => {},
  };
}

// Clicking a row marks it read and returns where to go: the most specific
// place there is, or null when the Notification has nowhere to go.
export function openNotification(
  feed: NotificationFeed,
  notification: FeedNotification
): string | null {
  if (notification.readAt === null) {
    feed.markRead(notification.id).catch((error) => {
      console.error("[notifications] could not mark read", error);
    });
  }
  const url = notification.data.url;
  return typeof url === "string" && url !== "" ? url : null;
}
