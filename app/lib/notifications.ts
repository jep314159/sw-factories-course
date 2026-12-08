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

// What a person can mute, in the order the settings card lists them.
export const NOTIFICATION_CATEGORIES = [
  "refund-request-updates",
  "open-refund-requests",
  "seat-claims",
  "enrollments",
  "discussion-questions",
  "discussion-replies",
] as const;

export type NotificationCategory = (typeof NOTIFICATION_CATEGORIES)[number];

// Each Notification kind belongs to one category.
export const NOTIFICATION_KIND_CATEGORIES: Record<
  NotificationKind,
  NotificationCategory
> = {
  "refund-request-confirmation": "refund-request-updates",
  "refund-request-approved": "refund-request-updates",
  "refund-request-declined": "refund-request-updates",
  "open-refund-request": "open-refund-requests",
  "seat-claimed": "seat-claims",
  "new-enrollment": "enrollments",
  "discussion-question": "discussion-questions",
  "discussion-reply": "discussion-replies",
};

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

import { formatPrice } from "~/lib/utils";

export type NotificationRow = { title: string; detail: string | null };

function price(data: NotificationData): string | null {
  const amount = data.amount;
  return typeof amount === "number" ? formatPrice(amount) : null;
}

function purchaseOf(data: NotificationData): string {
  return [text(data, "courseTitle"), price(data)].filter(Boolean).join(", ");
}

// "Lead: rest", dropping whichever part is missing.
function labelled(lead: string | null, rest: string | null): string {
  return [lead, rest].filter(Boolean).join(": ");
}

function seatsLeft(data: NotificationData): string | null {
  const left = data.seatsLeft;
  if (typeof left !== "number") return null;
  if (left === 0) return "no Seats left";
  return left === 1 ? "1 Seat left" : `${left} Seats left`;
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
        detail: labelled(text(data, "lessonTitle"), text(data, "snippet")),
      };
    case "discussion-reply":
      return {
        title: `${who} replied to your question`,
        detail: labelled(text(data, "lessonTitle"), text(data, "snippet")),
      };
    case "refund-request-confirmation":
      return {
        title: "We have your Refund Request",
        detail: `${purchaseOf(data)}: under review`,
      };
    case "open-refund-request":
      return {
        title: `${who} asked for a refund`,
        detail: labelled(purchaseOf(data), text(data, "reason")),
      };
    case "refund-request-approved":
      return {
        title: "Your Refund Request was approved",
        detail: labelled(purchaseOf(data), text(data, "decisionNote")),
      };
    case "refund-request-declined":
      return {
        title: "Your Refund Request was declined",
        detail: [
          labelled(purchaseOf(data), text(data, "decisionNote")),
          "You can ask again.",
        ].join(". "),
      };
    case "seat-claimed":
      return {
        title: `${who} claimed a Seat`,
        detail: labelled(text(data, "courseTitle"), seatsLeft(data)),
      };
    case "new-enrollment":
      return {
        title: `${who} enrolled`,
        detail: text(data, "courseTitle"),
      };
    default:
      return { title: "New Notification", detail: null };
  }
}
