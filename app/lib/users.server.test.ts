import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import {
  adminUpdateUser,
  resetAllUsersNotifications,
  signUp,
  syncAllUsers,
  updateProfile,
} from "./users.server";
import { fakeNotifications } from "./notifications.fake.server";

type TestDb = ReturnType<typeof createTestDb>;

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let notifications: ReturnType<typeof fakeNotifications>;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  notifications = fakeNotifications();
});

function getUser(userId: number) {
  return db.select().from(schema.users).where(eq(schema.users.id, userId)).get();
}

describe("signUp", () => {
  it("creates a Student and syncs them with the default preferences", async () => {
    const { userId, created } = await signUp(db, notifications, {
      name: "Grace Hopper",
      email: "grace@example.com",
    });

    expect(created).toBe(true);
    expect(getUser(userId)).toMatchObject({
      name: "Grace Hopper",
      email: "grace@example.com",
      role: schema.UserRole.Student,
    });
    expect(notifications.identified).toEqual([
      {
        id: userId,
        name: "Grace Hopper",
        email: "grace@example.com",
        avatarUrl: null,
      },
    ]);
    expect(notifications.preferences.get(userId)).toMatchObject({
      enrollments: { feed: false },
      "discussion-replies": { feed: true },
    });
  });

  it("signs into an existing account without creating or syncing anyone", async () => {
    const { userId, created } = await signUp(db, notifications, {
      name: "Someone Else",
      email: base.user.email,
    });

    expect(created).toBe(false);
    expect(userId).toBe(base.user.id);
    expect(getUser(userId)?.name).toBe("Test User");
    expect(notifications.identified).toEqual([]);
  });

  it("still creates the user when the sync fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = fakeNotifications({ failWith: new Error("Knock is down") });

    const { userId, created } = await signUp(db, failing, {
      name: "Grace Hopper",
      email: "grace@example.com",
    });

    expect(created).toBe(true);
    expect(getUser(userId)?.email).toBe("grace@example.com");
  });
});

describe("updateProfile", () => {
  it("syncs the new name", async () => {
    await updateProfile(db, notifications, base.user.id, {
      name: "Renamed User",
      bio: "Hello",
    });

    expect(getUser(base.user.id)).toMatchObject({
      name: "Renamed User",
      bio: "Hello",
    });
    expect(notifications.identified).toEqual([
      {
        id: base.user.id,
        name: "Renamed User",
        email: base.user.email,
        avatarUrl: null,
      },
    ]);
  });

  it("doesn't sync when only the bio changes", async () => {
    await updateProfile(db, notifications, base.user.id, {
      name: base.user.name,
      bio: "Just the bio",
    });

    expect(getUser(base.user.id)?.bio).toBe("Just the bio");
    expect(notifications.identified).toEqual([]);
  });

  it("still saves the profile when the sync fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = fakeNotifications({ failWith: new Error("Knock is down") });

    await updateProfile(db, failing, base.user.id, {
      name: "Renamed User",
      bio: null,
    });

    expect(getUser(base.user.id)?.name).toBe("Renamed User");
  });
});

describe("adminUpdateUser", () => {
  it("syncs the edited name and email", async () => {
    await adminUpdateUser(db, notifications, base.user.id, {
      name: "Edited",
      email: "edited@example.com",
    });

    expect(getUser(base.user.id)).toMatchObject({
      name: "Edited",
      email: "edited@example.com",
    });
    expect(notifications.identified).toEqual([
      {
        id: base.user.id,
        name: "Edited",
        email: "edited@example.com",
        avatarUrl: null,
      },
    ]);
  });
});

describe("syncAllUsers", () => {
  it("syncs every user and is safe to run again", async () => {
    notifications.preferences.set(base.instructor.id, {
      enrollments: { feed: true },
    });

    expect(await syncAllUsers(db, notifications)).toEqual({
      synced: 2,
      failed: 0,
    });
    await syncAllUsers(db, notifications);

    expect(notifications.identified.map((person) => person.id)).toEqual([
      base.user.id,
      base.instructor.id,
      base.user.id,
      base.instructor.id,
    ]);
    expect(notifications.preferenceWrites.map((write) => write.userId)).toEqual(
      [base.user.id]
    );
    expect(notifications.preferences.get(base.instructor.id)).toEqual({
      enrollments: { feed: true },
    });
  });

  it("carries on past a user whose sync fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = fakeNotifications({ failWith: new Error("Knock is down") });

    expect(await syncAllUsers(db, failing)).toEqual({ synced: 0, failed: 2 });
  });
});

describe("resetAllUsersNotifications", () => {
  it("overwrites everyone's preferences with the defaults and archives their feeds", async () => {
    notifications.preferences.set(base.instructor.id, {
      enrollments: { feed: true },
      "discussion-replies": { feed: false },
    });

    await resetAllUsersNotifications(db, notifications);

    for (const userId of [base.user.id, base.instructor.id]) {
      expect(notifications.preferences.get(userId)).toMatchObject({
        enrollments: { feed: false },
        "discussion-replies": { feed: true },
      });
    }
    expect(notifications.feedArchives).toEqual([
      [base.user.id, base.instructor.id],
    ]);
  });

  it("logs a failure instead of throwing", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const failing = fakeNotifications({ failWith: new Error("Knock is down") });

    await expect(
      resetAllUsersNotifications(db, failing)
    ).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });
});
