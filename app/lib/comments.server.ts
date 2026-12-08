import { eq } from "drizzle-orm";
import { comments, courses, lessons, modules, users } from "~/db/schema";
import { MAX_COMMENT_LENGTH, MIN_COMMENT_LENGTH } from "~/lib/comments";
import {
  archiveForCommentSafely,
  notificationKey,
  triggerSafely,
  type NotificationPerson,
  type Notifications,
} from "~/lib/notifications.server";
import type { Db } from "~/lib/service.server";
import { getDatabaseInstanceId } from "~/lib/database-instance.server";

// ─── Comments ───
// Writing Discussion Questions and Discussion Replies. Every function takes the
// database first (and `now` where it stamps a time), so tests can hand in an
// in-memory one. Functions that send Notifications take the Notifications port
// right after the database. Access checks stay in the routes; these enforce the rules of
// the thread itself.

export function getCommentById(db: Db, commentId: number) {
  return db.select().from(comments).where(eq(comments.id, commentId)).get();
}

export function getCourseForLesson(db: Db, lessonId: number) {
  return db
    .select({
      courseId: courses.id,
      courseTitle: courses.title,
      courseSlug: courses.slug,
      lessonTitle: lessons.title,
      instructorId: courses.instructorId,
    })
    .from(lessons)
    .innerJoin(modules, eq(lessons.moduleId, modules.id))
    .innerJoin(courses, eq(modules.courseId, courses.id))
    .where(eq(lessons.id, lessonId))
    .get();
}

function assertValidBody(body: string) {
  const trimmed = body.trim();
  if (trimmed.length < MIN_COMMENT_LENGTH) {
    throw new Error("Comment cannot be empty");
  }
  if (trimmed.length > MAX_COMMENT_LENGTH) {
    throw new Error(
      `Comment must be ${MAX_COMMENT_LENGTH} characters or fewer`
    );
  }
  return trimmed;
}

const SNIPPET_LENGTH = 140;

function snippetOf(body: string) {
  return body.length > SNIPPET_LENGTH
    ? `${body.slice(0, SNIPPET_LENGTH - 1)}…`
    : body;
}

function getPerson(db: Db, userId: number): NotificationPerson | undefined {
  return db
    .select({
      id: users.id,
      name: users.name,
      email: users.email,
      avatarUrl: users.avatarUrl,
    })
    .from(users)
    .where(eq(users.id, userId))
    .get();
}

// A null parentId creates a Discussion Question; otherwise a Discussion Reply.
// A Discussion Question notifies the course's Instructor, unless they asked it.
// A Discussion Reply notifies the question's author, unless they wrote it.
export async function createComment(
  db: Db,
  notifications: Notifications,
  userId: number,
  lessonId: number,
  parentId: number | null,
  body: string,
  now: Date
) {
  const trimmed = assertValidBody(body);

  const course = getCourseForLesson(db, lessonId);
  if (!course) {
    throw new Error("Lesson not found");
  }

  const parent = parentId === null ? null : getCommentById(db, parentId);
  if (parentId !== null) {
    if (!parent) {
      throw new Error("Parent comment not found");
    }
    if (parent.lessonId !== lessonId) {
      throw new Error("Parent comment belongs to a different lesson");
    }
    if (parent.parentId !== null) {
      throw new Error("Replies can only be one level deep");
    }
  }

  const comment = db
    .insert(comments)
    .values({
      userId,
      lessonId,
      parentId,
      body: trimmed,
      createdAt: now.toISOString(),
    })
    .returning()
    .get();

  const url = `/courses/${course.courseSlug}/lessons/${lessonId}#comment-${comment.id}`;

  if (!parent && course.instructorId !== userId) {
    const instructor = getPerson(db, course.instructorId);
    const asker = getPerson(db, userId);
    if (instructor && asker) {
      await triggerSafely(notifications, {
        kind: "discussion-question",
        recipients: [instructor],
        actor: asker,
        data: {
          instanceId: getDatabaseInstanceId(db),
          commentId: comment.id,
          lessonId,
          lessonTitle: course.lessonTitle,
          courseTitle: course.courseTitle,
          snippet: snippetOf(trimmed),
          url,
        },
        idempotencyKey: notificationKey(db, "discussion-question", comment.id),
      });
    }
  }

  if (parent && parent.userId !== userId) {
    const questionAuthor = getPerson(db, parent.userId);
    const replier = getPerson(db, userId);
    if (questionAuthor && replier) {
      await triggerSafely(notifications, {
        kind: "discussion-reply",
        recipients: [questionAuthor],
        actor: replier,
        data: {
          instanceId: getDatabaseInstanceId(db),
          commentId: comment.id,
          questionId: parent.id,
          lessonId,
          lessonTitle: course.lessonTitle,
          courseTitle: course.courseTitle,
          snippet: snippetOf(trimmed),
          url,
        },
        idempotencyKey: notificationKey(db, "discussion-reply", comment.id),
      });
    }
  }

  return comment;
}

export function updateComment(
  db: Db,
  commentId: number,
  userId: number,
  body: string,
  now: Date
) {
  const trimmed = assertValidBody(body);

  const existing = getCommentById(db, commentId);
  if (!existing) {
    throw new Error("Comment not found");
  }
  if (existing.deletedAt !== null) {
    throw new Error("Comment has been deleted");
  }
  if (existing.userId !== userId) {
    throw new Error("You can only edit your own comments");
  }

  return db
    .update(comments)
    .set({ body: trimmed, editedAt: now.toISOString() })
    .where(eq(comments.id, commentId))
    .returning()
    .get();
}

// Soft delete: the row stays so a deleted Discussion Question keeps its
// Discussion Replies readable. Deleting twice is a no-op. The first deletion
// archives the Notifications this comment caused; Discussion Reply
// Notifications under a deleted question stay.
export async function deleteComment(
  db: Db,
  notifications: Notifications,
  commentId: number,
  userId: number,
  isStaff: boolean,
  now: Date
) {
  const existing = getCommentById(db, commentId);
  if (!existing) {
    throw new Error("Comment not found");
  }
  if (existing.userId !== userId && !isStaff) {
    throw new Error("You can only delete your own comments");
  }
  if (existing.deletedAt !== null) {
    return existing;
  }

  const deleted = db
    .update(comments)
    .set({ deletedAt: now.toISOString() })
    .where(eq(comments.id, commentId))
    .returning()
    .get();

  await archiveForCommentSafely(notifications, {
    instanceId: getDatabaseInstanceId(db),
    commentId,
  });

  return deleted;
}
