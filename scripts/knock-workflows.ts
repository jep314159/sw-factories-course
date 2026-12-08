// Creates and commits Cadence's Knock workflows in the Development environment.
// Idempotent: re-running upserts each workflow and commits it again.
//
//   npm run knock:workflows
//
// Needs KNOCK_SERVICE_TOKEN (a Knock service token, from the Knock dashboard:
// Settings → Service tokens) in `.env` or the environment.
import { existsSync } from "node:fs";
import {
  KNOCK_FEED_CHANNEL_KEY,
  KNOCK_WORKFLOWS,
} from "../app/lib/knock-workflows";

const ENVIRONMENT = "development";

if (!process.env.KNOCK_SERVICE_TOKEN && existsSync(".env")) {
  process.loadEnvFile(".env");
}
const token = process.env.KNOCK_SERVICE_TOKEN;
if (!token) {
  console.error(
    [
      "KNOCK_SERVICE_TOKEN is not set. To get one:",
      "  1. Open https://dashboard.knock.app and pick the Cadence account.",
      "  2. Settings → Service tokens → Create service token.",
      "  3. Add KNOCK_SERVICE_TOKEN='knock_…' to .env and run this again.",
    ].join("\n")
  );
  process.exit(1);
}

let failed = false;
for (const workflow of Object.values(KNOCK_WORKFLOWS)) {
  const url = new URL(`https://control.knock.app/v1/workflows/${workflow.key}`);
  url.searchParams.set("environment", ENVIRONMENT);
  url.searchParams.set("commit", "true");
  url.searchParams.set("commit_message", "Cadence Notifications setup");

  const response = await fetch(url, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      workflow: {
        name: workflow.name,
        categories: [workflow.category],
        // Cadence writes the row text from the trigger data; Knock needs a
        // template for the step to be valid. An email step can follow later.
        steps: [
          {
            type: "channel",
            ref: "in_app_feed_1",
            channel_key: KNOCK_FEED_CHANNEL_KEY,
            template: {
              markdown_body: workflow.name,
              action_url: "{{ data.url }}",
            },
          },
        ],
      },
    }),
  });

  const body = await response.json().catch(() => null);
  if (response.ok && body?.workflow?.valid) {
    console.log(`✓ ${workflow.key} (${workflow.category})`);
  } else {
    failed = true;
    console.error(
      `✗ ${workflow.key}: ${response.status} ${JSON.stringify(body).slice(0, 300)}`
    );
  }
}

process.exit(failed ? 1 : 0);
