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

import { formatPrice } from "~/lib/utils";

export type NotificationRow = { title: string; detail: string | null };

function price(data: NotificationData): string | null {
  const amount = data.amount;
  return typeof amount === "number" ? formatPrice(amount) : null;
}

function purchaseOf(data: NotificationData): string {
  return [text(data, "courseTitle"), price(data)].filter(Boolean).join(", ");
}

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
    case "refund-request-confirmation":
      return {
        title: "We have your Refund Request",
        detail: `${purchaseOf(data)}: under review`,
      };
    case "open-refund-request":
      return {
        title: `${who} asked for a refund`,
        detail: [purchaseOf(data), text(data, "reason")]
          .filter(Boolean)
          .join(": "),
      };
    case "refund-request-approved":
      return {
        title: "Your Refund Request was approved",
        detail: [purchaseOf(data), text(data, "decisionNote")]
          .filter(Boolean)
          .join(": "),
      };
    case "refund-request-declined":
      return {
        title: "Your Refund Request was declined",
        detail: [
          [purchaseOf(data), text(data, "decisionNote")]
            .filter(Boolean)
            .join(": "),
          "You can ask again.",
        ].join(". "),
      };
    default:
      return { title: "New Notification", detail: null };
  }
}
