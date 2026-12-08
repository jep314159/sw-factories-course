import { describe, it, expect, beforeEach } from "vitest";
import {
  getPreferences,
  setPreference,
  syncUser,
  type NotificationPerson,
} from "./notifications.server";
import { fakeNotifications } from "./notifications.fake.server";

const ADA: NotificationPerson = {
  id: 7,
  name: "Ada Lovelace",
  email: "ada@example.com",
  avatarUrl: "https://example.com/ada.png",
};

const DEFAULTS = {
  "refund-request-updates": { feed: true },
  "open-refund-requests": { feed: true },
  "seat-claims": { feed: true },
  enrollments: { feed: false },
  "discussion-questions": { feed: true },
  "discussion-replies": { feed: true },
};

let notifications: ReturnType<typeof fakeNotifications>;

beforeEach(() => {
  notifications = fakeNotifications();
});

describe("syncUser", () => {
  it("identifies the user and writes the default preferences when they have none", async () => {
    await syncUser(notifications, ADA);

    expect(notifications.identified).toEqual([ADA]);
    expect(notifications.preferenceWrites).toEqual([
      { userId: ADA.id, preferences: DEFAULTS },
    ]);
    expect(await getPreferences(notifications, ADA.id)).toEqual(DEFAULTS);
  });

  it("leaves existing preferences alone", async () => {
    notifications.preferences.set(ADA.id, { enrollments: { feed: true } });

    await syncUser(notifications, ADA);

    expect(notifications.identified).toEqual([ADA]);
    expect(notifications.preferenceWrites).toEqual([]);
    expect(notifications.preferences.get(ADA.id)).toEqual({
      enrollments: { feed: true },
    });
  });

  it("writes the defaults only once when run again", async () => {
    await syncUser(notifications, ADA);
    await syncUser(notifications, ADA);

    expect(notifications.identified).toHaveLength(2);
    expect(notifications.preferenceWrites).toHaveLength(1);
  });
});

describe("setPreference", () => {
  it("merges one category and leaves the others as they were", async () => {
    await syncUser(notifications, ADA);
    await setPreference(notifications, ADA.id, "discussion-replies", "feed", false);
    await setPreference(notifications, ADA.id, "enrollments", "feed", true);

    expect(await getPreferences(notifications, ADA.id)).toEqual({
      ...DEFAULTS,
      "discussion-replies": { feed: false },
      enrollments: { feed: true },
    });
  });

  it("starts from the defaults for a user with no preferences yet", async () => {
    await setPreference(notifications, ADA.id, "seat-claims", "feed", false);

    expect(notifications.preferences.get(ADA.id)).toEqual({
      ...DEFAULTS,
      "seat-claims": { feed: false },
    });
  });
});

describe("getPreferences", () => {
  it("shows the defaults for a user with no preferences yet", async () => {
    expect(await getPreferences(notifications, ADA.id)).toEqual(DEFAULTS);
  });

  it("fills categories the user has never set with their defaults", async () => {
    notifications.preferences.set(ADA.id, { "seat-claims": { feed: false } });

    expect(await getPreferences(notifications, ADA.id)).toEqual({
      ...DEFAULTS,
      "seat-claims": { feed: false },
    });
  });
});
