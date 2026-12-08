import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { createComment, deleteComment, updateComment } from "./comments.server";
import { fakeNotifications } from "./notifications.fake.server";

type TestDb = ReturnType<typeof createTestDb>;

const NOW = new Date(2026, 9, 6, 12, 0, 0);

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;
let lessonId: number;
let notifications: ReturnType<typeof fakeNotifications>;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
  notifications = fakeNotifications();

  const module = db
    .insert(schema.modules)
    .values({ courseId: base.course.id, title: "Basics", position: 1 })
    .returning()
    .get();

  lessonId = db
    .insert(schema.lessons)
    .values({ moduleId: module.id, title: "Lesson 1", position: 1 })
    .returning()
    .get().id;
});

describe("createComment", () => {
  it("creates a Discussion Question with a trimmed body", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "  How do closures work?  ",
      NOW
    );

    expect(question).toMatchObject({
      userId: base.user.id,
      lessonId,
      parentId: null,
      body: "How do closures work?",
      createdAt: NOW.toISOString(),
      deletedAt: null,
    });
  });

  it("creates a Discussion Reply under a Discussion Question", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    const reply = await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      question.id,
      "Because.",
      NOW
    );

    expect(reply).toMatchObject({
      userId: base.instructor.id,
      parentId: question.id,
      body: "Because.",
    });
  });

  it("refuses a reply to a Discussion Reply", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    const reply = await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      question.id,
      "Because.",
      NOW
    );

    await expect(
      createComment(
        db,
        notifications,
        base.user.id,
        lessonId,
        reply.id,
        "But why?",
        NOW
      )
    ).rejects.toThrow("Replies can only be one level deep");
  });

  it("refuses an empty comment", async () => {
    await expect(
      createComment(db, notifications, base.user.id, lessonId, null, "   ", NOW)
    ).rejects.toThrow("Comment cannot be empty");
  });
});

describe("Discussion Reply Notification", () => {
  it("goes to the question's author, from the replier, keyed by the reply", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "How do closures work?",
      NOW
    );

    const reply = await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      question.id,
      "They capture their scope.",
      NOW
    );

    const replyNotifications = notifications.triggers.filter(
      (t) => t.kind === "discussion-reply"
    );
    expect(replyNotifications).toHaveLength(1);
    const [notification] = replyNotifications;
    expect(notification.recipients.map((r) => r.id)).toEqual([base.user.id]);
    expect(notification.actor?.id).toBe(base.instructor.id);
    expect(notification.idempotencyKey).toBe(`discussion-reply:${reply.id}`);
    expect(notification.data).toMatchObject({
      commentId: reply.id,
      lessonTitle: "Lesson 1",
      snippet: "They capture their scope.",
      url: `/courses/test-course/lessons/${lessonId}#comment-${reply.id}`,
    });
  });

  it("is not sent when the author replies to their own question", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      question.id,
      "Never mind, found it.",
      NOW
    );

    expect(
      notifications.triggers.filter((t) => t.kind === "discussion-reply")
    ).toEqual([]);
  });

  it("never goes to others in the thread, only the question's author", async () => {
    const other = db
      .insert(schema.users)
      .values({
        name: "Other Student",
        email: "other@example.com",
        role: schema.UserRole.Student,
      })
      .returning()
      .get();
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    await createComment(
      db,
      notifications,
      other.id,
      lessonId,
      question.id,
      "Same question here.",
      NOW
    );

    await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      question.id,
      "Because.",
      NOW
    );

    const recipients = notifications.triggers
      .filter((t) => t.kind === "discussion-reply")
      .map((t) => t.recipients.map((r) => r.id));
    expect(recipients).toEqual([[base.user.id], [base.user.id]]);
  });

  it("does not fail the reply when sending fails, and the reply stays saved", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    const failing = fakeNotifications({ failWith: new Error("Knock is down") });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const reply = await createComment(
      db,
      failing,
      base.instructor.id,
      lessonId,
      question.id,
      "Because.",
      NOW
    );

    const saved = db
      .select()
      .from(schema.comments)
      .where(eq(schema.comments.id, reply.id))
      .get();
    expect(saved?.body).toBe("Because.");
  });
});

describe("deleteComment", () => {
  const LATER = new Date(2026, 9, 7, 9, 0, 0);

  it("soft-deletes the author's own comment", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    const deleted = deleteComment(db, question.id, base.user.id, false, LATER);

    expect(deleted).toMatchObject({
      id: question.id,
      body: "Why?",
      deletedAt: LATER.toISOString(),
    });
  });

  it("lets staff delete someone else's comment", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    const deleted = deleteComment(
      db,
      question.id,
      base.instructor.id,
      true,
      LATER
    );

    expect(deleted.deletedAt).toBe(LATER.toISOString());
  });

  it("refuses to delete someone else's comment without staff rights", async () => {
    const question = await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    expect(() =>
      deleteComment(db, question.id, base.user.id, false, LATER)
    ).toThrow("You can only delete your own comments");
  });

  it("keeps the first deletion time when deleted twice", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    deleteComment(db, question.id, base.user.id, false, NOW);

    const again = deleteComment(db, question.id, base.user.id, false, LATER);

    expect(again.deletedAt).toBe(NOW.toISOString());
  });
});

describe("updateComment", () => {
  it("lets the author edit their comment and marks it edited", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    const later = new Date(2026, 9, 7, 9, 0, 0);

    const edited = updateComment(
      db,
      question.id,
      base.user.id,
      " Why not? ",
      later
    );

    expect(edited).toMatchObject({
      body: "Why not?",
      editedAt: later.toISOString(),
    });
  });
});
