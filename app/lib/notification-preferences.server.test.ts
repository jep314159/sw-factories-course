import { describe, it, expect, beforeEach } from "vitest";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import {
  listPreferenceSwitches,
  savePreferenceSwitch,
} from "./notification-preferences.server";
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

async function shownCategories(userId: number) {
  return (await listPreferenceSwitches(db, notifications, userId)).map(
    (s) => s.category
  );
}

describe("listPreferenceSwitches", () => {
  it("shows only Discussion Replies to a Student with nothing bought", async () => {
    expect(await listPreferenceSwitches(db, notifications, base.user.id)).toEqual(
      [{ category: "discussion-replies", enabled: true }]
    );
  });

  it("adds Refund Request updates once the person has a Purchase", async () => {
    db.insert(schema.purchases)
      .values({ userId: base.user.id, courseId: base.course.id, amountPaid: 4900 })
      .run();

    expect(await shownCategories(base.user.id)).toEqual([
      "refund-request-updates",
      "discussion-replies",
    ]);
  });

  it("adds Open Refund Requests for a Platform Admin", async () => {
    const admin = db
      .insert(schema.users)
      .values({ name: "Admin", email: "admin@example.com", role: schema.UserRole.Admin })
      .returning()
      .get();

    expect(await shownCategories(admin.id)).toEqual([
      "open-refund-requests",
      "discussion-replies",
    ]);
  });

  it("adds Seat claims for a Team Admin, not a plain Team member", async () => {
    const team = db.insert(schema.teams).values({}).returning().get();
    db.insert(schema.teamMembers)
      .values([
        { teamId: team.id, userId: base.user.id, role: schema.TeamMemberRole.Admin },
        { teamId: team.id, userId: base.instructor.id, role: schema.TeamMemberRole.Member },
      ])
      .run();

    expect(await shownCategories(base.user.id)).toEqual([
      "seat-claims",
      "discussion-replies",
    ]);
    expect(await shownCategories(base.instructor.id)).not.toContain("seat-claims");
  });

  it("adds Enrollments and Discussion Questions for an Instructor, with their stored values", async () => {
    notifications.preferences.set(base.instructor.id, {
      "discussion-questions": { feed: false },
    });

    expect(
      await listPreferenceSwitches(db, notifications, base.instructor.id)
    ).toEqual([
      { category: "enrollments", enabled: false },
      { category: "discussion-questions", enabled: false },
      { category: "discussion-replies", enabled: true },
    ]);
  });
});

describe("listPreferenceSwitches for Instructors", () => {
  it("follows owning a course, not the Instructor role label", async () => {
    const courselessInstructor = db
      .insert(schema.users)
      .values({
        name: "No Courses",
        email: "nocourses@example.com",
        role: schema.UserRole.Instructor,
      })
      .returning()
      .get();
    db.insert(schema.courses)
      .values({
        title: "Student-owned Course",
        slug: "student-owned-course",
        description: "A course whose Instructor has the Student role",
        salesCopy: "Sales copy",
        status: schema.CourseStatus.Draft,
        instructorId: base.user.id,
        categoryId: base.category.id,
      })
      .run();

    expect(await shownCategories(courselessInstructor.id)).toEqual([
      "discussion-replies",
    ]);
    expect(await shownCategories(base.user.id)).toEqual([
      "enrollments",
      "discussion-questions",
      "discussion-replies",
    ]);
  });
});

describe("savePreferenceSwitch", () => {
  it("saves one category and leaves the others unchanged", async () => {
    notifications.preferences.set(base.instructor.id, {
      enrollments: { feed: true },
      "discussion-questions": { feed: false },
    });

    await savePreferenceSwitch(
      db,
      notifications,
      base.instructor.id,
      "discussion-replies",
      false
    );

    expect(
      await listPreferenceSwitches(db, notifications, base.instructor.id)
    ).toEqual([
      { category: "enrollments", enabled: true },
      { category: "discussion-questions", enabled: false },
      { category: "discussion-replies", enabled: false },
    ]);
    expect(notifications.preferences.get(base.instructor.id)).toEqual({
      enrollments: { feed: true },
      "discussion-questions": { feed: false },
      "discussion-replies": { feed: false },
    });
  });

  it("refuses a category whose switch the person isn't shown", async () => {
    await expect(
      savePreferenceSwitch(db, notifications, base.user.id, "enrollments", true)
    ).rejects.toThrow();
    expect(notifications.preferenceWrites).toEqual([]);
  });
});
