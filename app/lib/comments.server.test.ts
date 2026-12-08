import { describe, it, expect, beforeEach, vi } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { createComment, deleteComment, updateComment } from "./comments.server";
import { fakeNotifications } from "./notifications.fake.server";
import { getDatabaseInstanceId } from "./database-instance.server";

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
    expect(notification.idempotencyKey).toBe(
      `${getDatabaseInstanceId(db)}:discussion-reply:${reply.id}`
    );
    expect(notification.data).toMatchObject({
      instanceId: getDatabaseInstanceId(db),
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

describe("Discussion Question Notification", () => {
  it("goes to the Instructor, from the Student who asked, keyed by the question", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "How do closures work?",
      NOW
    );

    const questionNotifications = notifications.triggers.filter(
      (t) => t.kind === "discussion-question"
    );
    expect(questionNotifications).toHaveLength(1);
    const [notification] = questionNotifications;
    expect(notification.recipients.map((r) => r.id)).toEqual([
      base.instructor.id,
    ]);
    expect(notification.actor?.id).toBe(base.user.id);
    expect(notification.idempotencyKey).toBe(
      `${getDatabaseInstanceId(db)}:discussion-question:${question.id}`
    );
    expect(notification.data).toMatchObject({
      instanceId: getDatabaseInstanceId(db),
      commentId: question.id,
      lessonTitle: "Lesson 1",
      snippet: "How do closures work?",
      url: `/courses/test-course/lessons/${lessonId}#comment-${question.id}`,
    });
  });

  it("goes to the Instructor when a Platform Admin asks", async () => {
    const admin = db
      .insert(schema.users)
      .values({
        name: "Admin",
        email: "admin@example.com",
        role: schema.UserRole.Admin,
      })
      .returning()
      .get();

    await createComment(
      db,
      notifications,
      admin.id,
      lessonId,
      null,
      "Is this still current?",
      NOW
    );

    const questionNotifications = notifications.triggers.filter(
      (t) => t.kind === "discussion-question"
    );
    expect(
      questionNotifications.map((t) => t.recipients.map((r) => r.id))
    ).toEqual([[base.instructor.id]]);
    expect(questionNotifications[0].actor?.id).toBe(admin.id);
  });

  it("is not sent when the Instructor asks", async () => {
    await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      null,
      "Pinned: ask here.",
      NOW
    );

    expect(notifications.triggers).toEqual([]);
  });

  it("is not sent for a Discussion Reply", async () => {
    const question = await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      null,
      "Pinned: ask here.",
      NOW
    );

    await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      question.id,
      "Thanks!",
      NOW
    );

    expect(
      notifications.triggers.filter((t) => t.kind === "discussion-question")
    ).toEqual([]);
  });

  it("does not fail the question when sending fails, and the question stays saved", async () => {
    const failing = fakeNotifications({ failWith: new Error("Knock is down") });
    vi.spyOn(console, "error").mockImplementation(() => {});

    const question = await createComment(
      db,
      failing,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    const saved = db
      .select()
      .from(schema.comments)
      .where(eq(schema.comments.id, question.id))
      .get();
    expect(saved?.body).toBe("Why?");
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

    const deleted = await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      LATER
    );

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

    const deleted = await deleteComment(
      db,
      notifications,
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

    await expect(
      deleteComment(db, notifications, question.id, base.user.id, false, LATER)
    ).rejects.toThrow("You can only delete your own comments");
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
    await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      NOW
    );

    const again = await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      LATER
    );

    expect(again.deletedAt).toBe(NOW.toISOString());
  });

  it("archives the Notifications a deleted question caused", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      LATER
    );

    expect(notifications.archives).toEqual([
      { instanceId: getDatabaseInstanceId(db), commentId: question.id },
    ]);
  });

  it("archives the Notifications a deleted reply caused", async () => {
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

    await deleteComment(
      db,
      notifications,
      reply.id,
      base.instructor.id,
      false,
      LATER
    );

    expect(notifications.archives).toEqual([
      { instanceId: getDatabaseInstanceId(db), commentId: reply.id },
    ]);
  });

  it("leaves the reply Notifications under a deleted question alone", async () => {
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

    await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      LATER
    );

    expect(notifications.archives.map((a) => a.commentId)).not.toContain(
      reply.id
    );
  });

  it("archives only on the first deletion", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      NOW
    );

    await deleteComment(
      db,
      notifications,
      question.id,
      base.user.id,
      false,
      LATER
    );

    expect(notifications.archives).toEqual([
      { instanceId: getDatabaseInstanceId(db), commentId: question.id },
    ]);
  });

  it("archives nothing when the deletion is refused", async () => {
    const question = await createComment(
      db,
      notifications,
      base.instructor.id,
      lessonId,
      null,
      "Why?",
      NOW
    );

    await expect(
      deleteComment(db, notifications, question.id, base.user.id, false, LATER)
    ).rejects.toThrow();

    expect(notifications.archives).toEqual([]);
  });

  it("does not fail the deletion when archiving fails, and the deletion stays saved", async () => {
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

    await deleteComment(db, failing, question.id, base.user.id, false, LATER);

    const saved = db
      .select()
      .from(schema.comments)
      .where(eq(schema.comments.id, question.id))
      .get();
    expect(saved?.deletedAt).toBe(LATER.toISOString());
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

  it("changes no Notification", async () => {
    const question = await createComment(
      db,
      notifications,
      base.user.id,
      lessonId,
      null,
      "Why?",
      NOW
    );
    const sentBeforeEdit = [...notifications.triggers];

    updateComment(db, question.id, base.user.id, "Why not?", NOW);

    expect(notifications.triggers).toEqual(sentBeforeEdit);
    expect(notifications.archives).toEqual([]);
  });
});
