import { useEffect, useState } from "react";
import { Bell } from "lucide-react";
import { Popover } from "radix-ui";
import { UserAvatar } from "~/components/user-avatar";
import {
  EMPTY_FEED_STATE,
  type FeedNotification,
  type NotificationFeedConfig,
  type NotificationFeedState,
} from "~/lib/notification-feed";
import { describeNotification } from "~/lib/notifications";
import { cn, formatRelativeTime } from "~/lib/utils";

// Opens the person's Notification Feed in the browser and keeps it live.
// Without a config (keyless dev) the feed stays empty. Key the caller on the
// user id so a DevUI switch tears down the old feed and opens a new one.
function useNotificationFeed(
  config: NotificationFeedConfig | null
): NotificationFeedState {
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
    };
  }, [config?.userId, config?.userToken]);

  return state;
}

function NotificationRow({ notification }: { notification: FeedNotification }) {
  const row = describeNotification(
    notification.kind,
    notification.data,
    notification.actor?.name ?? null
  );
  const unread = notification.readAt === null;

  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      {notification.actor ? (
        <UserAvatar
          name={notification.actor.name ?? "?"}
          avatarUrl={notification.actor.avatarUrl}
          className="size-8 shrink-0"
        />
      ) : (
        <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-bold text-primary-foreground">
          C
        </span>
      )}
      <div className="min-w-0 flex-1">
        <p className={cn("truncate text-sm", unread && "font-semibold")}>
          {row.title}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          {row.detail ? `${row.detail} · ` : ""}
          {formatRelativeTime(notification.insertedAt)}
        </p>
      </div>
    </li>
  );
}

export function NotificationBell({
  config,
}: {
  config: NotificationFeedConfig | null;
}) {
  const feed = useNotificationFeed(config);
  const unseen = feed.unseenCount;

  return (
    <Popover.Root>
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
          </div>
          <div className="flex-1 overflow-y-auto">
            {feed.notifications.length === 0 ? (
              <p className="p-8 text-center text-sm text-muted-foreground">
                You're all caught up.
              </p>
            ) : (
              <ul>
                {feed.notifications.map((notification) => (
                  <NotificationRow
                    key={notification.id}
                    notification={notification}
                  />
                ))}
              </ul>
            )}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
