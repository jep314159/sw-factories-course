import { databaseInstance } from "~/db/schema";
import type { Db } from "~/lib/service.server";

// ─── Database instance ───
// A random id each database gets from its migration, so a reseed gets a new
// one. Ids like comment and Refund Request ids restart on reseed while vendors
// such as the Knock Development environment are shared, so anything Cadence
// keys by them in a vendor is namespaced with this id.

const cache = new WeakMap<object, string>();

export function getDatabaseInstanceId(db: Db): string {
  const cached = cache.get(db);
  if (cached) return cached;
  const row = db.select().from(databaseInstance).get();
  if (!row) throw new Error("The database has no instance id; run migrations");
  cache.set(db, row.id);
  return row.id;
}
