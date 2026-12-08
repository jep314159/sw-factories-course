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
};

export interface NotificationFeed {
  getState(): NotificationFeedState;
  // Called with every change, including Notifications arriving live.
  subscribe(listener: (state: NotificationFeedState) => void): () => void;
  // Loads the first page and starts listening for live updates.
  open(): Promise<void>;
  close(): void;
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
};

export function emptyNotificationFeed(): NotificationFeed {
  return {
    getState: () => EMPTY_FEED_STATE,
    subscribe: () => () => {},
    open: async () => {},
    close: () => {},
  };
}
