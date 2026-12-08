// PROTOTYPE, throwaway: variant B, "Sidebar entry + drawer" (#16). Never merge.
// "Notifications" is a sidebar entry. Badge = UNREAD count (stays until you read them).
// It opens a full-height drawer from the right with Unread/All tabs, Today/Earlier groups,
// and per-row hover actions.
import { useEffect, useState } from "react";
import { useNavigate } from "react-router";
import { Archive, Bell, MailOpen, Mail, X } from "lucide-react";
import { cn } from "~/lib/utils";
import { ago, isToday, kindOf, useFeed, type FeedItem } from "./feed";

export function VariantBNavItem({ onOpen }: { onOpen: () => void }) {
  const feed = useFeed();
  if (!feed.enabled) return null;
  return (
    <button
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-md px-3 py-2 text-sm font-medium text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
    >
      <Bell className="size-4" />
      Notifications
      {feed.unread > 0 && (
        <span className="ml-auto rounded-full bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground">
          {feed.unread}
        </span>
      )}
    </button>
  );
}

export function VariantBDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const feed = useFeed();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"unread" | "all">("unread");

  useEffect(() => {
    if (!open) return;
    feed.markSeen();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open) return null;

  const visible = tab === "unread" ? feed.items.filter((i) => !i.read_at) : feed.items;
  const today = visible.filter((i) => isToday(i.inserted_at));
  const earlier = visible.filter((i) => !isToday(i.inserted_at));

  const row = (item: FeedItem) => {
    const kind = kindOf(item);
    return (
      <li key={item.id} className="group relative">
        <button
          onClick={() => {
            feed.markRead([item.id]);
            onClose();
            if (item.data?.url) navigate(item.data.url);
          }}
          className="flex w-full items-start gap-3 rounded-lg px-3 py-3 text-left transition-colors hover:bg-accent"
        >
          <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-full", kind.tone)}>
            {kind.icon}
          </span>
          <span className="min-w-0 flex-1 pr-14">
            <span className="block text-xs font-medium uppercase tracking-wide text-muted-foreground">
              {kind.label} · {ago(item.inserted_at)}
            </span>
            <span className={cn("mt-0.5 block text-sm leading-snug", item.read_at ? "text-muted-foreground" : "font-medium")}>
              {kind.text(item.data ?? {})}
            </span>
          </span>
        </button>
        {!item.read_at && <span className="absolute right-3 top-4 size-2 rounded-full bg-blue-500 group-hover:hidden" />}
        <span className="absolute right-2 top-2 hidden gap-1 group-hover:flex">
          <button
            title={item.read_at ? "Mark as unread" : "Mark as read"}
            onClick={() => (item.read_at ? feed.markUnread([item.id]) : feed.markRead([item.id]))}
            className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
          >
            {item.read_at ? <Mail className="size-4" /> : <MailOpen className="size-4" />}
          </button>
          <button
            title="Archive"
            onClick={() => feed.archive([item.id])}
            className="rounded p-1 text-muted-foreground hover:bg-background hover:text-foreground"
          >
            <Archive className="size-4" />
          </button>
        </span>
      </li>
    );
  };

  return (
    <div className="fixed inset-0 z-[55] flex justify-end">
      <div className="absolute inset-0 bg-black/30" onClick={onClose} />
      <aside className="relative flex h-full w-[26rem] flex-col border-l bg-background shadow-2xl">
        <div className="flex items-center justify-between px-5 pb-2 pt-5">
          <h2 className="text-lg font-semibold">Notifications</h2>
          <button onClick={onClose} className="rounded p-1 text-muted-foreground hover:bg-accent">
            <X className="size-5" />
          </button>
        </div>
        <div className="flex gap-4 border-b px-5 text-sm">
          {(["unread", "all"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={cn(
                "-mb-px border-b-2 pb-2 capitalize",
                tab === t ? "border-primary font-semibold" : "border-transparent text-muted-foreground"
              )}
            >
              {t}
              {t === "unread" && feed.unread > 0 && ` (${feed.unread})`}
            </button>
          ))}
        </div>
        <div className="flex-1 overflow-y-auto px-2 py-2">
          {visible.length === 0 && (
            <p className="px-3 py-16 text-center text-sm text-muted-foreground">
              {tab === "unread" ? "Nothing unread. Nice." : "No Notifications yet."}
            </p>
          )}
          {today.length > 0 && (
            <>
              <h3 className="px-3 pb-1 pt-2 text-xs font-semibold text-muted-foreground">Today</h3>
              <ul>{today.map(row)}</ul>
            </>
          )}
          {earlier.length > 0 && (
            <>
              <h3 className="px-3 pb-1 pt-4 text-xs font-semibold text-muted-foreground">Earlier</h3>
              <ul>{earlier.map(row)}</ul>
            </>
          )}
        </div>
        <div className="border-t px-5 py-3">
          <button
            onClick={feed.markAllRead}
            disabled={feed.unread === 0}
            className="text-sm font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
          >
            Mark all as read
          </button>
        </div>
      </aside>
    </div>
  );
}
