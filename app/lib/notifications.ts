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
    case "discussion-question":
      return {
        title: `${who} asked a question`,
        detail: [text(data, "lessonTitle"), text(data, "snippet")]
          .filter(Boolean)
          .join(": "),
      };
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
