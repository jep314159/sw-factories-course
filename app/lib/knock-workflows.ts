import {
  NOTIFICATION_KIND_CATEGORIES,
  type NotificationCategory,
  type NotificationChannel,
  type NotificationKind,
} from "~/lib/notifications";

// Knock's key for each preference category; the workflows below name them.
export const KNOCK_CATEGORIES: Record<NotificationCategory, string> = {
  "refund-request-updates": "refunds",
  "open-refund-requests": "refund-requests",
  "seat-claims": "seats",
  enrollments: "enrollments",
  "discussion-questions": "discussion-questions",
  "discussion-replies": "discussion-replies",
};

// Several keys predate the kind names; they're what Knock Development has.
const WORKFLOW_KEYS_AND_NAMES: Record<
  NotificationKind,
  { key: string; name: string }
> = {
  "refund-request-confirmation": {
    key: "refund-request-confirmation",
    name: "Refund Request confirmation",
  },
  "refund-request-approved": {
    key: "refund-approved",
    name: "Refund Request approved",
  },
  "refund-request-declined": {
    key: "refund-declined",
    name: "Refund Request declined",
  },
  "open-refund-request": {
    key: "refund-request-opened",
    name: "Open Refund Request",
  },
  "seat-claimed": { key: "seat-claimed", name: "Seat claimed" },
  "new-enrollment": { key: "new-enrollment", name: "New Enrollment" },
  "discussion-question": {
    key: "discussion-question",
    name: "Discussion Question",
  },
  "discussion-reply": { key: "discussion-reply", name: "Discussion Reply" },
};

// How each Notification kind maps onto Knock. Shared by the Knock adapters
// (server and browser) and `scripts/knock-workflows.ts`, which creates them.
// A workflow's category follows from its kind's Notification category.
export const KNOCK_WORKFLOWS = Object.fromEntries(
  Object.entries(WORKFLOW_KEYS_AND_NAMES).map(([kind, workflow]) => [
    kind,
    {
      ...workflow,
      category:
        KNOCK_CATEGORIES[
          NOTIFICATION_KIND_CATEGORIES[kind as NotificationKind]
        ],
    },
  ])
) as Record<NotificationKind, { key: string; name: string; category: string }>;

// Knock stores preferences per channel type.
export const KNOCK_CHANNEL_TYPES: Record<NotificationChannel, "in_app_feed"> = {
  feed: "in_app_feed",
};

export const KNOCK_FEED_CHANNEL_KEY = "sw-factories-course-cadence";

export function kindForWorkflowKey(key: string): NotificationKind | null {
  for (const [kind, workflow] of Object.entries(KNOCK_WORKFLOWS)) {
    if (workflow.key === key) return kind as NotificationKind;
  }
  return null;
}
