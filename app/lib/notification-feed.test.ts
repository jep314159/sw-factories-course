import { describe, it, expect } from "vitest";
import {
  emptyNotificationFeed,
  openNotification,
  type FeedNotification,
  type NotificationFeed,
} from "./notification-feed";

function recordingFeed() {
  const markedRead: string[] = [];
  const feed: NotificationFeed = {
    ...emptyNotificationFeed(),
    markRead: async (id) => {
      markedRead.push(id);
    },
  };
  return { feed, markedRead };
}

function notification(
  overrides: Partial<FeedNotification> = {}
): FeedNotification {
  return {
    id: "msg_1",
    kind: "discussion-reply",
    actor: null,
    data: { url: "/courses/test-course/lessons/7#comment-42" },
    insertedAt: "2026-12-08T10:00:00.000Z",
    seenAt: null,
    readAt: null,
    ...overrides,
  };
}

describe("openNotification", () => {
  it("marks an unread Notification read and goes to its most specific place", () => {
    const { feed, markedRead } = recordingFeed();

    const destination = openNotification(feed, notification());

    expect(markedRead).toEqual(["msg_1"]);
    expect(destination).toBe("/courses/test-course/lessons/7#comment-42");
  });

  it("only marks a Notification with nowhere to go read", () => {
    const { feed, markedRead } = recordingFeed();

    const destination = openNotification(
      feed,
      notification({ kind: "refund-request-confirmation", data: {} })
    );

    expect(markedRead).toEqual(["msg_1"]);
    expect(destination).toBeNull();
  });

  it("doesn't mark an already-read Notification read again", () => {
    const { feed, markedRead } = recordingFeed();

    const destination = openNotification(
      feed,
      notification({ readAt: "2026-12-08T11:00:00.000Z" })
    );

    expect(markedRead).toEqual([]);
    expect(destination).toBe("/courses/test-course/lessons/7#comment-42");
  });
});
