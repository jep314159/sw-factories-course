import type { BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import type * as schema from "~/db/schema";

// ─── Domain service plumbing ───
// Types every domain service shares. Services take the database first, so
// tests can hand in an in-memory one, and report a refused action as a
// `Failure` the route turns into a response.

export type Db = BetterSQLite3Database<typeof schema>;

export type Failure = {
  ok: false;
  status: 400 | 403 | 404 | 409;
  error: string;
};
