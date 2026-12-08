import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import {
  Bell,
  Check,
  GraduationCap,
  MessageSquare,
  Receipt,
  Settings,
  UsersRound,
} from "lucide-react";
import { Popover } from "radix-ui";
import { UserAvatar } from "~/components/user-avatar";
import {
  EMPTY_FEED_STATE,
  emptyNotificationFeed,
  openNotification,
  type FeedNotification,
  type NotificationFeed,
  type NotificationFeedConfig,
  type NotificationFeedState,
} from "~/lib/notification-feed";
import {
  describeNotification,
  type NotificationKind,
} from "~/lib/notifications";
import { cn, formatRelativeTime } from "~/lib/utils";

// Opens the person's Notification Feed in the browser and keeps it live.
// Without a config (keyless dev) the feed stays empty. Key the caller on the
// user id so a DevUI switch tears down the old feed and opens a new one.
function useNotificationFeed(config: NotificationFeedConfig | null): {
  feed: NotificationFeed;
  state: NotificationFeedState;
} {
  const [feed, setFeed] = useState<NotificationFeed>(emptyNotificationFeed);
  const [state, setState] = useState(EMPTY_FEED_STATE);

  useEffect(() => {
    if (!config) return;
    let closed = false;
    let close = () => {};

    // Loaded in the browser only; the Knock client never runs on the server.
    import("~/lib/notification-feed.knock").then(
      ({ knockNotificationFeed }) => {
        if (closed) return;
        const feed = knockNotificationFeed(config);
        const unsubscribe = feed.subscribe(setState);
        setFeed(feed);
        close = () => {
          unsubscribe();
          feed.close();
        };
        feed.open().catch((error) => {
          console.error("[notifications] could not open the feed", error);
        });
      }
    );

    return () => {
      closed = true;
      close();
      setFeed(emptyNotificationFeed());
    };
  }, [config?.userId, config?.userToken]);

  return { feed, state };
}

const CATEGORY_ICONS: Record<NotificationKind, ReactNode> = {
  "refund-request-confirmation": <Receipt />,
  "refund-request-approved": <Receipt />,
  "refund-request-declined": <Receipt />,
  "open-refund-request": <Receipt />,
  "seat-claimed": <UsersRound />,
  "new-enrollment": <GraduationCap />,
  "discussion-question": <MessageSquare />,
  "discussion-reply": <MessageSquare />,
};

function NotificationRow({
  notification,
  onOpen,
  onMarkRead,
}: {
  notification: FeedNotification;
  onOpen: () => void;
  onMarkRead: () => void;
}) {
  const row = describeNotification(
    notification.kind,
    notification.data,
    notification.actor?.name ?? null
  );
  const unread = notification.readAt === null;

  return (
    <li className="flex items-center gap-3 px-4 py-2.5 hover:bg-accent">
      <span className="relative shrink-0">
        {notification.actor ? (
          <UserAvatar
            name={notification.actor.name ?? "?"}
            avatarUrl={notification.actor.avatarUrl}
            className={cn("size-9", !unread && "opacity-60")}
          />
        ) : (
          // Notifications from Cadence itself have no sender.
          <span
            className={cn(
              "flex size-9 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground",
              !unread && "opacity-60"
            )}
          >
            C
          </span>
        )}
        {notification.kind && (
          <span className="absolute -bottom-0.5 -right-0.5 flex size-4 items-center justify-center rounded-full bg-popover text-muted-foreground ring-1 ring-border [&_svg]:size-2.5">
            {CATEGORY_ICONS[notification.kind]}
          </span>
        )}
      </span>
      <button
        type="button"
        onClick={onOpen}
        className="min-w-0 flex-1 text-left"
      >
        <span
          className={cn("block truncate text-sm", unread && "font-semibold")}
        >
          {row.title}
        </span>
        <span className="block truncate text-xs text-muted-foreground">
          {row.detail ? `${row.detail} · ` : ""}
          {formatRelativeTime(notification.insertedAt)}
        </span>
      </button>
      {unread && (
        <button
          type="button"
          onClick={onMarkRead}
          title="Mark as read"
          aria-label="Mark as read"
          className="shrink-0 rounded-full p-1 text-muted-foreground hover:bg-background hover:text-primary"
        >
          <Check className="size-4" />
        </button>
      )}
    </li>
  );
}

// Loads the next page whenever the end of the list scrolls into view. It
// observes again after each page so a short page still pulls in the next.
function LoadMoreSentinel({
  state,
  onVisible,
}: {
  state: NotificationFeedState;
  onVisible: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const count = state.notifications.length;

  useEffect(() => {
    const element = ref.current;
    if (!element || !state.hasMore || state.loadingMore) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) onVisible();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [count, state.hasMore, state.loadingMore]);

  return (
    <div ref={ref} className="p-3 text-center text-xs text-muted-foreground">
      {state.loadingMore
        ? "Loading…"
        : !state.hasMore && count > 0 && "That's everything."}
    </div>
  );
}

function logFailure(action: string) {
  return (error: unknown) => {
    console.error(`[notifications] could not ${action}`, error);
  };
}

export function NotificationBell({
  config,
}: {
  config: NotificationFeedConfig | null;
}) {
  const { feed, state } = useNotificationFeed(config);
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const unseen = state.unseenCount;

  function onOpenChange(next: boolean) {
    setOpen(next);
    if (next && unseen > 0)
      feed.markAllSeen().catch(logFailure("mark all seen"));
  }

  function onOpenNotification(notification: FeedNotification) {
    const destination = openNotification(feed, notification);
    if (!destination) return;
    setOpen(false);
    navigate(destination);
  }

  return (
    <Popover.Root open={open} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <button
          type="button"
          aria-label={
            unseen > 0 ? `Notifications (${unseen} unseen)` : "Notifications"
          }
          className="relative rounded-md p-1.5 text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          <Bell className="size-4" />
          {unseen > 0 && (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
              {unseen > 9 ? "9+" : unseen}
            </span>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="right"
          align="start"
          sideOffset={12}
          className="z-50 flex max-h-[calc(100vh-2rem)] w-[26rem] flex-col overflow-hidden rounded-xl border bg-popover text-popover-foreground shadow-2xl"
        >
          <div className="flex items-center gap-2 bg-muted/60 px-4 py-3">
            <Bell className="size-4" />
            <span className="font-semibold">Notifications</span>
            <button
              type="button"
              onClick={() =>
                feed.markAllRead().catch(logFailure("mark all read"))
              }
              disabled={state.unreadCount === 0}
              className="ml-auto text-xs font-medium text-primary hover:underline disabled:opacity-40 disabled:hover:no-underline"
            >
              Mark all as read
            </button>
            <Link
              to="/settings#notifications"
              onClick={() => setOpen(false)}
              title="Notification settings"
              aria-label="Notification settings"
              className="rounded-md p-1 text-muted-foreground hover:bg-background hover:text-foreground"
            >
              <Settings className="size-4" />
            </Link>
          </div>
          <div className="flex-1 overflow-y-auto">
            {state.notifications.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                You're all caught up.
              </p>
            ) : (
              <ul>
                {state.notifications.map((notification) => (
                  <NotificationRow
                    key={notification.id}
                    notification={notification}
                    onOpen={() => onOpenNotification(notification)}
                    onMarkRead={() =>
                      feed
                        .markRead(notification.id)
                        .catch(logFailure("mark read"))
                    }
                  />
                ))}
              </ul>
            )}
            <LoadMoreSentinel
              state={state}
              onVisible={() =>
                feed.fetchNextPage().catch(logFailure("load more"))
              }
            />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
