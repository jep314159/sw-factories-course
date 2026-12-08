// One-off backfill: syncs every user in `data.db` to Knock, identifying them
// and giving anyone without preferences the defaults (Enrollments off, the
// rest on). Safe to run again: existing preferences are left alone.
//
//   npm run knock:sync-users
//
// Needs KNOCK_SECRET_API_KEY (or KNOCK_API_KEY) in `.env` or the environment.
import { db } from "../app/db";
import {
  getNotifications,
  loadKnockEnv,
} from "../app/lib/notifications.server";
import { syncAllUsers } from "../app/lib/users.server";

if (!loadKnockEnv().secretApiKey) {
  console.error(
    "No Knock secret key: set KNOCK_SECRET_API_KEY in .env and run this again."
  );
  process.exit(1);
}

const { synced, failed } = await syncAllUsers(db, getNotifications());
console.log(`Synced ${synced} users to Knock (${failed} failed).`);
if (failed > 0) process.exit(1);
