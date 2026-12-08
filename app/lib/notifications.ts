// ─── Notifications (shared) ───
// Notification kinds and the row text the Notification Feed shows for each.
// Safe for both server and browser; vendor names live in the adapters.

export type NotificationKind =
  | "refund-request-confirmation"
  | "refund-request-approved"
  | "refund-request-declined"
  | "open-refund-request"
  | "seat-claimed"
  | "new-enrollment"
  | "discussion-question"
  | "discussion-reply";

// What a person can mute. Each Notification kind belongs to one category.
export type NotificationCategory =
  | "refund-request-updates"
  | "open-refund-requests"
  | "seat-claims"
  | "enrollments"
  | "discussion-questions"
  | "discussion-replies";

// Only the feed exists in v1; email can join as a new channel.
export type NotificationChannel = "feed";

// A full preference set: every category × channel, true when it's on.
export type NotificationPreferences = Record<
  NotificationCategory,
  Record<NotificationChannel, boolean>
>;

export const DEFAULT_NOTIFICATION_PREFERENCES: NotificationPreferences = {
  "refund-request-updates": { feed: true },
  "open-refund-requests": { feed: true },
  "seat-claims": { feed: true },
  enrollments: { feed: false },
  "discussion-questions": { feed: true },
  "discussion-replies": { feed: true },
};

// Flat scalars only: the feed drops nested values, and lookups by trigger data
// match on type, so ids stay numbers.
export type NotificationData = Record<string, string | number | boolean | null>;

export type NotificationRow = { title: string; detail: string | null };

function text(data: NotificationData, key: string): string | null {
  const value = data[key];
  return value === null || value === undefined ? null : String(value);
}

// Cadence writes each row from the Notification's data, not vendor templates.
export function describeNotification(
  kind: NotificationKind | null,
  data: NotificationData,
  actorName: string | null
): NotificationRow {
  const who = actorName ?? text(data, "actorName") ?? "Someone";
  switch (kind) {
    case "discussion-reply":
      return {
        title: `${who} replied to your question`,
        detail: [text(data, "lessonTitle"), text(data, "snippet")]
          .filter(Boolean)
          .join(": "),
      };
    default:
      return { title: "New Notification", detail: null };
  }
}
