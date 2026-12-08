import type { NotificationKind } from "~/lib/notifications";

// How each Notification kind maps onto Knock. Shared by the Knock adapters
// (server and browser) and `scripts/knock-workflows.ts`, which creates them.
// Several keys predate the kind names; they're what Knock Development has.
export const KNOCK_WORKFLOWS: Record<
  NotificationKind,
  { key: string; name: string; category: string }
> = {
  "refund-request-confirmation": {
    key: "refund-request-confirmation",
    name: "Refund Request confirmation",
    category: "refunds",
  },
  "refund-request-approved": {
    key: "refund-approved",
    name: "Refund Request approved",
    category: "refunds",
  },
  "refund-request-declined": {
    key: "refund-declined",
    name: "Refund Request declined",
    category: "refunds",
  },
  "open-refund-request": {
    key: "refund-request-opened",
    name: "Open Refund Request",
    category: "refund-requests",
  },
  "seat-claimed": {
    key: "seat-claimed",
    name: "Seat claimed",
    category: "seats",
  },
  "new-enrollment": {
    key: "new-enrollment",
    name: "New Enrollment",
    category: "enrollments",
  },
  "discussion-question": {
    key: "discussion-question",
    name: "Discussion Question",
    category: "discussion-questions",
  },
  "discussion-reply": {
    key: "discussion-reply",
    name: "Discussion Reply",
    category: "discussion-replies",
  },
};

export const KNOCK_FEED_CHANNEL_KEY = "sw-factories-course-cadence";

export function kindForWorkflowKey(key: string): NotificationKind | null {
  for (const [kind, workflow] of Object.entries(KNOCK_WORKFLOWS)) {
    if (workflow.key === key) return kind as NotificationKind;
  }
  return null;
}
