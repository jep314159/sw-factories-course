// PROTOTYPE, throwaway: spike for "Does Knock hold up against Cadence?" (#18).
// Lives on the prototype/knock-spike branch only. Never merge.
import { useCallback, useEffect, useState } from "react";
import { Form, useNavigation } from "react-router";
import { eq, ne } from "drizzle-orm";
import type { Route } from "./+types/prototype.knock";
import { db } from "~/db";
import { users } from "~/db/schema";
import { getCurrentUserId } from "~/lib/session";
import {
  ensureOptInDefaults,
  getPreferences,
  identifyUser,
  knockPublicConfig,
  recipientId,
  setCategoryFeedPreference,
  signUserToken,
  triggerWorkflow,
} from "~/lib/knock-prototype.server";

export async function loader({ request }: Route.LoaderArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) return { user: null } as const;
  const user = db.select().from(users).where(eq(users.id, userId)).get();
  if (!user) return { user: null } as const;

  const recipient = recipientId(user.id);
  const identify = await identifyUser(user);
  await ensureOptInDefaults(recipient);
  const preferences = await getPreferences(recipient);

  return {
    user: { id: user.id, name: user.name, role: user.role },
    recipient,
    userToken: signUserToken(recipient),
    identifyStatus: identify.status,
    preferences: preferences.body,
    ...knockPublicConfig(),
  } as const;
}

export async function action({ request }: Route.ActionArgs) {
  const userId = await getCurrentUserId(request);
  if (!userId) throw new Response("Pick a user in the DevUI panel", { status: 401 });
  const me = db.select().from(users).where(eq(users.id, userId)).get()!;
  const someoneElse = db.select().from(users).where(ne(users.id, userId)).get()!;
  await identifyUser(someoneElse);

  const form = await request.formData();
  const intent = form.get("intent");
  const recipient = recipientId(me.id);
  const actor = recipientId(someoneElse.id);

  if (intent === "discussion-reply") {
    const result = await triggerWorkflow("discussion-reply", recipient, actor, {
      actor_name: someoneElse.name,
      question_title: "How do loaders and actions differ?",
      url: "/courses",
    });
    return { intent, ...result };
  }
  if (intent === "new-enrollment") {
    const result = await triggerWorkflow("new-enrollment", recipient, actor, {
      actor_name: someoneElse.name,
      course_title: "Intro to React Router",
      url: "/instructor",
    });
    return { intent, ...result };
  }
  if (intent === "toggle-enrollments") {
    const result = await setCategoryFeedPreference(recipient, "enrollments", form.get("enabled") === "true");
    return { intent, ...result };
  }
  return { intent, status: 400, body: "unknown intent" };
}

type FeedItem = {
  id: string;
  inserted_at: string;
  seen_at: string | null;
  read_at: string | null;
  source: { key: string; categories?: string[] };
  actors: { name?: string; id?: string }[];
  blocks: { name: string; rendered: string }[];
};
type Feed = {
  entries: FeedItem[];
  meta: { total_count: number; unread_count: number; unseen_count: number };
};

const API = "https://api.knock.app/v1";

export default function KnockPrototype({ loaderData, actionData }: Route.ComponentProps) {
  if (!loaderData.user) {
    return <div className="p-8">Pick a user in the DevUI panel first.</div>;
  }
  return <Spike data={loaderData} actionData={actionData} />;
}

function Spike({
  data,
  actionData,
}: {
  data: Exclude<Route.ComponentProps["loaderData"], { user: null }>;
  actionData: Route.ComponentProps["actionData"];
}) {
  const navigation = useNavigation();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [log, setLog] = useState<string[]>([]);
  const note = (line: string) => setLog((l) => [`${new Date().toLocaleTimeString()}  ${line}`, ...l]);

  const knock = useCallback(
    async (path: string, init: RequestInit = {}, signed = true) => {
      const response = await fetch(`${API}${path}`, {
        ...init,
        headers: {
          Authorization: `Bearer ${data.publicKey}`,
          "Content-Type": "application/json",
          ...(signed ? { "X-Knock-User-Token": data.userToken } : {}),
        },
      });
      const text = await response.text();
      return { status: response.status, body: text ? JSON.parse(text) : null };
    },
    [data.publicKey, data.userToken]
  );

  const loadFeed = useCallback(async () => {
    const r = await knock(`/users/${data.recipient}/feeds/${data.feedChannelId}?page_size=20`);
    note(`list feed → ${r.status}`);
    if (r.status === 200) setFeed(r.body);
  }, [knock, data.recipient, data.feedChannelId]);

  useEffect(() => {
    setFeed(null);
    loadFeed();
  }, [loadFeed]);

  useEffect(() => {
    if (actionData) {
      note(`${actionData.intent} → ${actionData.status} ${JSON.stringify(actionData.body).slice(0, 160)}`);
      setTimeout(loadFeed, 1500);
    }
  }, [actionData]);

  const batch = async (status: "seen" | "read" | "unread" | "unseen", ids: string[]) => {
    if (ids.length === 0) return;
    const r = await knock(`/messages/batch/${status}`, {
      method: "POST",
      body: JSON.stringify({ message_ids: ids }),
    });
    note(`mark ${ids.length} ${status} → ${r.status}`);
    await loadFeed();
  };

  const tryUnsigned = async () => {
    const r = await knock(`/users/${data.recipient}/feeds/${data.feedChannelId}`, {}, false);
    note(`feed WITHOUT user token → ${r.status} ${r.body?.code ?? ""}`);
  };
  const tryOtherUser = async () => {
    const other = String(Number(data.recipient) === 1 ? 2 : 1);
    const r = await knock(`/users/${other}/feeds/${data.feedChannelId}`);
    note(`someone else's feed (user ${other}) with MY token → ${r.status} ${r.body?.code ?? ""}`);
  };

  const enrollmentsOn = data.preferences?.categories?.enrollments?.channel_types?.in_app_feed ?? data.preferences?.categories?.enrollments;
  const busy = navigation.state !== "idle";

  return (
    <div className="mx-auto max-w-4xl space-y-6 p-8">
      <header className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-amber-600">Prototype, throwaway</p>
        <h1 className="text-2xl font-bold">Does Knock hold up against Cadence?</h1>
        <p className="text-sm text-muted-foreground">
          Switch users in the DevUI panel, trigger Notifications and watch this user's Notification Feed come straight from
          Knock with a signed user token.
        </p>
      </header>

      <section className="grid grid-cols-3 gap-4 rounded-lg border p-4 text-sm">
        <Field label="Signed in as" value={`${data.user.name} (${data.user.role})`} />
        <Field label="Knock recipient" value={data.recipient} />
        <Field label="Identify" value={String(data.identifyStatus)} />
        <Field label="Unseen" value={feed ? String(feed.meta.unseen_count) : "…"} />
        <Field label="Unread" value={feed ? String(feed.meta.unread_count) : "…"} />
        <Field label="Total" value={feed ? String(feed.meta.total_count) : "…"} />
        <Field label="Enrollments in feed" value={enrollmentsOn === false ? "off" : enrollmentsOn ? "on" : "unset"} />
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Checks</h2>
        <div className="flex flex-wrap gap-2">
          <Form method="post">
            <button name="intent" value="discussion-reply" disabled={busy} className="btn">
              2. Someone replies to my Discussion Question
            </button>
          </Form>
          <Form method="post">
            <button name="intent" value="new-enrollment" disabled={busy} className="btn">
              4. Someone enrolls in my course
            </button>
          </Form>
          <Form method="post">
            <input type="hidden" name="enabled" value={enrollmentsOn === false ? "true" : "false"} />
            <button name="intent" value="toggle-enrollments" disabled={busy} className="btn">
              4. Turn Enrollments {enrollmentsOn === false ? "on" : "off"}
            </button>
          </Form>
          <button onClick={tryUnsigned} className="btn">1. Read feed without a token</button>
          <button onClick={tryOtherUser} className="btn">1. Read another user's feed</button>
          <button onClick={loadFeed} className="btn">3. Refresh feed</button>
          <button onClick={() => batch("seen", feed?.entries.filter((e) => !e.seen_at).map((e) => e.id) ?? [])} className="btn">
            3. Mark all seen
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Notification Feed</h2>
        {!feed ? (
          <p className="text-sm text-muted-foreground">Loading…</p>
        ) : feed.entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">Empty.</p>
        ) : (
          <ul className="divide-y rounded-lg border">
            {feed.entries.map((item) => (
              <li key={item.id} className={`flex items-start gap-3 p-3 text-sm ${item.read_at ? "opacity-60" : ""}`}>
                <span className={`mt-1 h-2 w-2 rounded-full ${item.seen_at ? "bg-transparent" : "bg-blue-500"}`} />
                <div className="flex-1">
                  <div dangerouslySetInnerHTML={{ __html: item.blocks[0]?.rendered ?? "(no body)" }} />
                  <div className="text-xs text-muted-foreground">
                    {item.source.key} · {new Date(item.inserted_at).toLocaleString()} · {item.seen_at ? "seen" : "unseen"} ·{" "}
                    {item.read_at ? "read" : "unread"}
                  </div>
                </div>
                <button onClick={() => batch(item.read_at ? "unread" : "read", [item.id])} className="btn text-xs">
                  {item.read_at ? "Mark unread" : "Mark read"}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Log</h2>
        <pre className="max-h-64 overflow-auto rounded-lg bg-muted p-3 text-xs">{log.join("\n") || "—"}</pre>
      </section>

      <style>{`.btn{border:1px solid hsl(var(--border, 0 0% 85%));border-radius:6px;padding:6px 10px;font-size:13px}.btn:hover{background:rgba(0,0,0,.04)}.btn:disabled{opacity:.5}`}</style>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className="font-medium">{value}</div>
    </div>
  );
}
