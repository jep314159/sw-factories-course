// PROTOTYPE, throwaway: variant C, "Inbox page + toasts" (#16). Never merge.
// No popover at all. New Notifications pop a toast; the sidebar entry only shows a dot while
// something is unseen. /notifications is a full inbox: filter by kind, bulk-select, archive.
import { useEffect, useState } from "react";
import { NavLink, useNavigate } from "react-router";
import { toast } from "sonner";
import { Archive, Bell, MailOpen } from "lucide-react";
import { cn } from "~/lib/utils";
import { ago, kindOf, useFeed } from "./feed";

export function VariantCNavItem() {
  const feed = useFeed();
  if (!feed.enabled) return null;
  return (
    <NavLink
      to="/notifications"
      className={({ isActive }) =>
        cn(
          "flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors",
          isActive
            ? "bg-sidebar-accent text-sidebar-accent-foreground"
            : "text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        )
      }
    >
      <span className="relative">
        <Bell className="size-4" />
        {feed.unseen > 0 && <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-red-500" />}
      </span>
      Notifications
    </NavLink>
  );
}

export function VariantCToasts() {
  const feed = useFeed();
  const navigate = useNavigate();
  useEffect(() => {
    for (const item of feed.arrivals) {
      const kind = kindOf(item);
      toast(kind.text(item.data ?? {}), {
        icon: kind.icon,
        action: item.data?.url
          ? {
              label: "View",
              onClick: () => {
                feed.markRead([item.id]);
                navigate(item.data!.url);
              },
            }
          : undefined,
      });
    }
  }, [feed.arrivals]);
  return null;
}

export function VariantCInboxPage() {
  const feed = useFeed();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<string>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (feed.loaded && feed.unseen > 0) feed.markSeen();
  }, [feed.loaded, feed.unseen]);

  if (!feed.enabled) return <div className="p-8">Pick a user in the DevUI panel first.</div>;

  const labels = [...new Set(feed.items.map((i) => kindOf(i).label))];
  const visible = feed.items.filter((i) =>
    filter === "all" ? true : filter === "unread" ? !i.read_at : kindOf(i).label === filter
  );
  const toggle = (id: string) =>
    setSelected((s) => {
      const n = new Set(s);
      n.has(id) ? n.delete(id) : n.add(id);
      return n;
    });
  const ids = [...selected];

  const filters = [
    { key: "all", label: "All", count: feed.items.length },
    { key: "unread", label: "Unread", count: feed.unread },
    ...labels.map((l) => ({ key: l, label: l, count: feed.items.filter((i) => kindOf(i).label === l).length })),
  ];

  return (
    <div className="mx-auto flex max-w-5xl gap-8 p-8">
      <nav className="w-48 shrink-0 space-y-1">
        <h1 className="mb-4 text-2xl font-bold">Notifications</h1>
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => {
              setFilter(f.key);
              setSelected(new Set());
            }}
            className={cn(
              "flex w-full items-center justify-between rounded-md px-3 py-1.5 text-sm",
              filter === f.key ? "bg-accent font-semibold" : "text-muted-foreground hover:bg-accent"
            )}
          >
            {f.label}
            <span className="text-xs">{f.count}</span>
          </button>
        ))}
      </nav>

      <section className="min-w-0 flex-1">
        <div className="mb-2 flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={visible.length > 0 && visible.every((i) => selected.has(i.id))}
            onChange={(e) => setSelected(new Set(e.target.checked ? visible.map((i) => i.id) : []))}
          />
          {ids.length > 0 ? (
            <>
              <span className="text-muted-foreground">{ids.length} selected</span>
              <button
                onClick={() => {
                  feed.markRead(ids);
                  setSelected(new Set());
                }}
                className="ml-2 flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent"
              >
                <MailOpen className="size-3.5" /> Mark read
              </button>
              <button
                onClick={() => {
                  feed.archive(ids);
                  setSelected(new Set());
                }}
                className="flex items-center gap-1 rounded border px-2 py-1 hover:bg-accent"
              >
                <Archive className="size-3.5" /> Archive
              </button>
            </>
          ) : (
            <button
              onClick={feed.markAllRead}
              disabled={feed.unread === 0}
              className="ml-auto text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
            >
              Mark all as read
            </button>
          )}
        </div>

        <ul className="divide-y rounded-lg border">
          {visible.length === 0 && (
            <li className="px-4 py-16 text-center text-sm text-muted-foreground">Nothing here.</li>
          )}
          {visible.map((item) => {
            const kind = kindOf(item);
            return (
              <li
                key={item.id}
                className={cn("flex items-center gap-3 px-4 py-3 text-sm", !item.read_at && "bg-primary/5")}
              >
                <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} />
                <span className={cn("rounded p-1", kind.tone)}>{kind.icon}</span>
                <button
                  onClick={() => {
                    feed.markRead([item.id]);
                    if (item.data?.url) navigate(item.data.url);
                  }}
                  className={cn("min-w-0 flex-1 truncate text-left hover:underline", item.read_at ? "text-muted-foreground" : "font-medium")}
                >
                  {kind.text(item.data ?? {})}
                </button>
                <span className="w-24 shrink-0 text-xs text-muted-foreground">{kind.label}</span>
                <span className="w-16 shrink-0 text-right text-xs text-muted-foreground">{ago(item.inserted_at)}</span>
              </li>
            );
          })}
        </ul>
      </section>
    </div>
  );
}
