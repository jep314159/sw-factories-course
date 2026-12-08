// PROTOTYPE, throwaway: spike for "Does Knock hold up against Cadence?" (#18).
import crypto from "node:crypto";

const API = "https://api.knock.app/v1";

if (!process.env.KNOCK_API_KEY) process.loadEnvFile(".env");

function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Error(`${name} missing from .env`);
  return value;
}

export function knockPublicConfig() {
  return {
    publicKey: env("KNOCK_PUBLIC_API_KEY"),
    feedChannelId: env("KNOCK_FEED_CHANNEL_ID"),
  };
}

export function recipientId(userId: number) {
  return String(userId);
}

export function signUserToken(recipient: string, ttlSeconds = 3600) {
  const pem = Buffer.from(env("KNOCK_SIGNING_KEY"), "base64").toString("utf8");
  const b64u = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  const data = `${b64u({ alg: "RS256", typ: "JWT" })}.${b64u({ sub: recipient, iat: now, exp: now + ttlSeconds })}`;
  const signature = crypto.sign("RSA-SHA256", Buffer.from(data), pem).toString("base64url");
  return `${data}.${signature}`;
}

async function secret(method: string, path: string, body?: unknown) {
  const response = await fetch(`${API}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env("KNOCK_API_KEY")}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

export function identifyUser(user: { id: number; name: string; email: string; avatarUrl: string | null }) {
  return secret("PUT", `/users/${recipientId(user.id)}`, {
    name: user.name,
    email: user.email,
    avatar: user.avatarUrl ?? undefined,
  });
}

export function triggerWorkflow(workflowKey: string, recipient: string, actor: string, data: object) {
  return secret("POST", `/workflows/${workflowKey}/trigger`, {
    recipients: [recipient],
    actor,
    data,
  });
}

export function getPreferences(recipient: string) {
  return secret("GET", `/users/${recipient}/preferences/default`);
}

export async function setCategoryFeedPreference(recipient: string, category: string, enabled: boolean) {
  const current = await getPreferences(recipient);
  const categories = current.status === 200 ? (current.body?.categories ?? {}) : {};
  return secret("PUT", `/users/${recipient}/preferences/default`, {
    workflows: current.body?.workflows ?? {},
    channel_types: current.body?.channel_types ?? {},
    categories: { ...categories, [category]: { channel_types: { in_app_feed: enabled } } },
  });
}

// "Off by default, opt-in": Cadence writes the default into the user's own
// preference set the first time it sees them, unless they've already chosen.
export async function ensureOptInDefaults(recipient: string) {
  const current = await getPreferences(recipient);
  const categories = current.body?.categories ?? {};
  if (current.status === 200 && !("enrollments" in categories)) {
    return setCategoryFeedPreference(recipient, "enrollments", false);
  }
  return current;
}
