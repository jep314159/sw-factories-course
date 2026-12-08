// PROTOTYPE, throwaway: variant A, "Bell + popover" (#16). Never merge.
// Bell beside the Cadence logo. Badge = UNSEEN count; opening the popover marks everything seen.
import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { Bell } from "lucide-react";
import { cn } from "~/lib/utils";
import { ago, kindOf, useFeed } from "./feed";

export function VariantABell() {
  const feed = useFeed();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    feed.markSeen();
    const onDown = (e: MouseEvent) => ref.current && !ref.current.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!feed.enabled) return null;

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        title="Notifications"
        className="relative rounded-md p-1.5 text-sidebar-foreground/70 transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
      >
        <Bell className="size-4" />
        {feed.unseen > 0 && (
          <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold text-white">
            {feed.unseen > 9 ? "9+" : feed.unseen}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute left-full top-0 z-40 ml-3 w-96 overflow-hidden rounded-lg border bg-popover text-popover-foreground shadow-xl">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="text-sm font-semibold">Notifications</span>
            <button
              onClick={feed.markAllRead}
              disabled={feed.unread === 0}
              className="text-xs font-medium text-primary hover:underline disabled:text-muted-foreground disabled:no-underline"
            >
              Mark all as read
            </button>
          </div>
          <ul className="max-h-[28rem] overflow-y-auto">
            {feed.items.length === 0 && (
              <li className="px-4 py-10 text-center text-sm text-muted-foreground">You're all caught up.</li>
            )}
            {feed.items.map((item) => {
              const kind = kindOf(item);
              return (
                <li key={item.id}>
                  <button
                    onClick={() => {
                      feed.markRead([item.id]);
                      setOpen(false);
                      if (item.data?.url) navigate(item.data.url);
                    }}
                    className={cn(
                      "flex w-full items-start gap-3 border-b px-4 py-3 text-left text-sm transition-colors last:border-b-0 hover:bg-accent",
                      !item.read_at && "bg-primary/5"
                    )}
                  >
                    <span className={cn("mt-0.5 rounded-full p-1.5", kind.tone)}>{kind.icon}</span>
                    <span className="flex-1">
                      <span className={cn("block leading-snug", item.read_at && "text-muted-foreground")}>
                        {kind.text(item.data ?? {})}
                      </span>
                      <span className="mt-1 block text-xs text-muted-foreground">{ago(item.inserted_at)}</span>
                    </span>
                    {!item.read_at && <span className="mt-2 size-2 shrink-0 rounded-full bg-blue-500" />}
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </div>
  );
}
