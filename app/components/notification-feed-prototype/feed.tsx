// PROTOTYPE, throwaway: "What does the Notification Feed look like in Cadence?" (#16).
// Headless Knock feed, read straight from the browser with the signed user token. Never merge.
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  BadgeX,
  MessageCircleQuestion,
  MessageSquareReply,
  Receipt,
  UserPlus,
  UsersRound,
} from "lucide-react";

export type KnockConfig = {
  publicKey: string;
  feedChannelId: string;
  recipient: string;
  userToken: string;
};

export type FeedItem = {
  id: string;
  inserted_at: string;
  seen_at: string | null;
  read_at: string | null;
  archived_at: string | null;
  source: { key: string };
  data: Record<string, any> | null;
};

const API = "https://api.knock.app/v1";
const POLL_MS = 4000;

function useKnockFeedState(config: KnockConfig | null) {
  const [items, setItems] = useState<FeedItem[]>([]);
  const [loaded, setLoaded] = useState(false);
  const known = useRef<Set<string> | null>(null);
  const [arrivals, setArrivals] = useState<FeedItem[]>([]);

  const call = useCallback(
    async (path: string, init: RequestInit = {}) => {
      if (!config) return null;
      const r = await fetch(`${API}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${config.publicKey}`,
          "X-Knock-User-Token": config.userToken,
          "Content-Type": "application/json",
        },
      });
      return r.ok ? r.json() : null;
    },
    [config?.publicKey, config?.userToken]
  );

  const refresh = useCallback(async () => {
    if (!config) return;
    const body = await call(`/users/${config.recipient}/feeds/${config.feedChannelId}?page_size=50&archived=exclude`);
    if (!body) return;
    const entries: FeedItem[] = body.entries;
    if (known.current) {
      const fresh = entries.filter((e) => !known.current!.has(e.id));
      if (fresh.length) setArrivals(fresh);
    }
    known.current = new Set(entries.map((e) => e.id));
    setItems(entries);
    setLoaded(true);
  }, [call, config?.recipient, config?.feedChannelId]);

  useEffect(() => {
    known.current = null;
    setItems([]);
    setLoaded(false);
    refresh();
    const t = setInterval(refresh, POLL_MS);
    return () => clearInterval(t);
  }, [refresh]);

  const mark = useCallback(
    async (status: "seen" | "read" | "unread" | "archived", ids: string[]) => {
      if (!ids.length) return;
      const now = new Date().toISOString();
      // Optimistic update so the UI reacts instantly.
      setItems((all) =>
        status === "archived"
          ? all.filter((i) => !ids.includes(i.id))
          : all.map((i) =>
              !ids.includes(i.id)
                ? i
                : status === "seen"
                  ? { ...i, seen_at: i.seen_at ?? now }
                  : status === "read"
                    ? { ...i, seen_at: i.seen_at ?? now, read_at: i.read_at ?? now }
                    : { ...i, read_at: null }
            )
      );
      await call(`/messages/batch/${status}`, { method: "POST", body: JSON.stringify({ message_ids: ids }) });
      refresh();
    },
    [call, refresh]
  );

  return {
    enabled: !!config,
    loaded,
    items,
    unseen: items.filter((i) => !i.seen_at).length,
    unread: items.filter((i) => !i.read_at).length,
    arrivals,
    markSeen: () => mark("seen", items.filter((i) => !i.seen_at).map((i) => i.id)),
    markRead: (ids: string[]) => mark("read", ids),
    markUnread: (ids: string[]) => mark("unread", ids),
    markAllRead: () => mark("read", items.filter((i) => !i.read_at).map((i) => i.id)),
    archive: (ids: string[]) => mark("archived", ids),
  };
}

type FeedState = ReturnType<typeof useKnockFeedState>;
const FeedContext = createContext<FeedState | null>(null);

export function NotificationFeedProvider({ config, children }: { config: KnockConfig | null; children: React.ReactNode }) {
  const state = useKnockFeedState(config);
  return <FeedContext.Provider value={state}>{children}</FeedContext.Provider>;
}

export function useFeed() {
  const ctx = useContext(FeedContext);
  if (!ctx) throw new Error("useFeed outside NotificationFeedProvider");
  return ctx;
}

// Cadence renders rows from the trigger data, not Knock's rendered template.
type Kind = { label: string; icon: React.ReactNode; tone: string; text: (d: any) => React.ReactNode };

export const kinds: Record<string, Kind> = {
  "refund-approved": {
    label: "Refunds",
    icon: <BadgeCheck className="size-4" />,
    tone: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300",
    text: (d) => (
      <>
        Your refund for <b>{d.course_title}</b> ({d.amount}) was approved
      </>
    ),
  },
  "refund-declined": {
    label: "Refunds",
    icon: <BadgeX className="size-4" />,
    tone: "bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300",
    text: (d) => (
      <>
        Your refund for <b>{d.course_title}</b> was declined
      </>
    ),
  },
  "refund-request-opened": {
    label: "Refund Requests",
    icon: <Receipt className="size-4" />,
    tone: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300",
    text: (d) => (
      <>
        <b>{d.actor_name}</b> requested a refund for <b>{d.course_title}</b>
      </>
    ),
  },
  "seat-claimed": {
    label: "Team",
    icon: <UsersRound className="size-4" />,
    tone: "bg-sky-100 text-sky-700 dark:bg-sky-950 dark:text-sky-300",
    text: (d) => (
      <>
        <b>{d.actor_name}</b> claimed a seat in <b>{d.course_title}</b>
      </>
    ),
  },
  "new-enrollment": {
    label: "Enrollments",
    icon: <UserPlus className="size-4" />,
    tone: "bg-violet-100 text-violet-700 dark:bg-violet-950 dark:text-violet-300",
    text: (d) => (
      <>
        <b>{d.actor_name}</b> enrolled in <b>{d.course_title}</b>
      </>
    ),
  },
  "discussion-question": {
    label: "Discussions",
    icon: <MessageCircleQuestion className="size-4" />,
    tone: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
    text: (d) => (
      <>
        <b>{d.actor_name}</b> asked “{d.question_title}”
      </>
    ),
  },
  "discussion-reply": {
    label: "Discussions",
    icon: <MessageSquareReply className="size-4" />,
    tone: "bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300",
    text: (d) => (
      <>
        <b>{d.actor_name}</b> replied to your question “{d.question_title}”
      </>
    ),
  },
};

export function kindOf(item: FeedItem): Kind {
  return (
    kinds[item.source.key] ?? {
      label: "Other",
      icon: <MessageSquareReply className="size-4" />,
      tone: "bg-muted text-muted-foreground",
      text: () => item.source.key,
    }
  );
}

export function ago(iso: string) {
  const s = Math.max(1, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function isToday(iso: string) {
  return new Date(iso).toDateString() === new Date().toDateString();
}
