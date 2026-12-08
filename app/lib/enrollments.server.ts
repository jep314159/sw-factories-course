import { and, eq, isNull } from "drizzle-orm";
import { coupons, courses, enrollments, purchases, users } from "~/db/schema";
import {
  notificationKey,
  triggerSafely,
  type Notifications,
} from "~/lib/notifications.server";
import {
  getSeatAvailability,
  type SeatAvailability,
} from "~/lib/refunds.server";
import type { Db, Failure } from "~/lib/service.server";
import { toPerson } from "~/lib/users.server";

// ─── Enrollments and Seat claims ───
// The two ways a Student gains an Enrollment: an Individual Purchase, or
// claiming a Seat on a Team Licence. Every function takes the database first
// and `now` last, so tests can hand in an in-memory one and a fixed time.
// Notifications are triggered after the write commits; a failure never fails
// the Enrollment or the Seat claim.

type Enrollment = typeof enrollments.$inferSelect;

type Queryable = Db | Parameters<Parameters<Db["transaction"]>[0]>[0];

function findEnrollment(db: Queryable, userId: number, courseId: number) {
  return db
    .select()
    .from(enrollments)
    .where(
      and(eq(enrollments.userId, userId), eq(enrollments.courseId, courseId))
    )
    .get();
}

export type EnrollResult = { ok: true; enrollment: Enrollment } | Failure;

/**
 * Enrolls a Student after an Individual Purchase. A Lapsed Student has no
 * Enrollment, so they can enroll again.
 */
export async function enrollStudent(
  db: Db,
  notifications: Notifications,
  userId: number,
  courseId: number,
  now: Date
): Promise<EnrollResult> {
  if (findEnrollment(db, userId, courseId)) {
    return {
      ok: false,
      status: 409,
      error: "User is already enrolled in this course",
    };
  }

  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, courseId))
    .get();
  if (!course) {
    return { ok: false, status: 404, error: "Course not found" };
  }

  const enrollment = db
    .insert(enrollments)
    .values({ userId, courseId, enrolledAt: now.toISOString() })
    .returning()
    .get();

  await notifyEnrollment(db, notifications, enrollment, "individual-purchase");
  return { ok: true, enrollment };
}

type Seat = typeof coupons.$inferSelect;

const SEAT_ON_HOLD =
  "This seat can't be claimed right now. Ask the person who shared it with you.";
const SEAT_REFUNDED =
  "This seat is no longer available. Ask the person who shared it with you.";

/** Why a Seat can't be claimed right now, or null if nothing stops it. */
export function seatUnavailableReason(
  availability: SeatAvailability
): string | null {
  if (availability === "on_hold") return SEAT_ON_HOLD;
  if (availability === "refunded") return SEAT_REFUNDED;
  return null;
}

export type ClaimSeatResult =
  { ok: true; enrollment: Enrollment; seat: Seat } | Failure;

/** Claims a Seat on a Team Licence by its code and enrolls the Student. */
export async function claimSeat(
  db: Db,
  notifications: Notifications,
  code: string,
  userId: number,
  userCountry: string,
  now: Date
): Promise<ClaimSeatResult> {
  const result = db.transaction((tx): ClaimSeatResult => {
    const coupon = tx
      .select()
      .from(coupons)
      .where(eq(coupons.code, code))
      .get();
    if (!coupon) {
      return { ok: false, status: 404, error: "Coupon not found" };
    }

    if (coupon.redeemedByUserId !== null) {
      return {
        ok: false,
        status: 409,
        error: "Coupon has already been redeemed",
      };
    }

    const unavailableReason = seatUnavailableReason(
      getSeatAvailability(tx, coupon)
    );
    if (unavailableReason) {
      return { ok: false, status: 409, error: unavailableReason };
    }

    if (findEnrollment(tx, userId, coupon.courseId)) {
      return {
        ok: false,
        status: 409,
        error: "You are already enrolled in this course",
      };
    }

    const purchase = tx
      .select()
      .from(purchases)
      .where(eq(purchases.id, coupon.purchaseId))
      .get();
    if (purchase?.country && purchase.country !== userCountry) {
      return {
        ok: false,
        status: 403,
        error:
          "This coupon can only be redeemed from the same country as the purchaser",
      };
    }

    const seat = tx
      .update(coupons)
      .set({ redeemedByUserId: userId, redeemedAt: now.toISOString() })
      .where(eq(coupons.id, coupon.id))
      .returning()
      .get();

    const enrollment = tx
      .insert(enrollments)
      .values({
        userId,
        courseId: coupon.courseId,
        enrolledAt: now.toISOString(),
      })
      .returning()
      .get();

    return { ok: true, enrollment, seat };
  });

  if (result.ok) {
    await notifySeatClaimed(db, notifications, result.seat);
    await notifyEnrollment(
      db,
      notifications,
      result.enrollment,
      "claimed-seat"
    );
  }
  return result;
}

function findUser(db: Db, userId: number) {
  return db.select().from(users).where(eq(users.id, userId)).get();
}

/** Tells the course's Instructor about a new Enrollment. */
async function notifyEnrollment(
  db: Db,
  notifications: Notifications,
  enrollment: Enrollment,
  via: "individual-purchase" | "claimed-seat"
) {
  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, enrollment.courseId))
    .get();
  const student = findUser(db, enrollment.userId);
  const instructor = course && findUser(db, course.instructorId);
  if (!course || !student || !instructor) return;

  await triggerSafely(notifications, {
    kind: "new-enrollment",
    recipients: instructor.id === student.id ? [] : [toPerson(instructor)],
    actor: toPerson(student),
    data: {
      enrollmentId: enrollment.id,
      courseId: course.id,
      courseTitle: course.title,
      via,
      url: `/instructor/${course.id}/students`,
    },
    idempotencyKey: notificationKey(db, "new-enrollment", enrollment.id),
  });
}

/** Tells the Team Admin who claimed a Seat and how many are left. */
async function notifySeatClaimed(
  db: Db,
  notifications: Notifications,
  seat: Seat
) {
  const purchase = db
    .select()
    .from(purchases)
    .where(eq(purchases.id, seat.purchaseId))
    .get();
  const course = db
    .select()
    .from(courses)
    .where(eq(courses.id, seat.courseId))
    .get();
  const teamAdmin = purchase && findUser(db, purchase.userId);
  const claimer =
    seat.redeemedByUserId === null ? null : findUser(db, seat.redeemedByUserId);
  if (!purchase || !course || !teamAdmin || !claimer) return;

  const seatsLeft = db
    .select({ id: coupons.id })
    .from(coupons)
    .where(
      and(
        eq(coupons.purchaseId, purchase.id),
        isNull(coupons.redeemedByUserId),
        isNull(coupons.refundedAt)
      )
    )
    .all().length;

  await triggerSafely(notifications, {
    kind: "seat-claimed",
    recipients: teamAdmin.id === claimer.id ? [] : [toPerson(teamAdmin)],
    actor: toPerson(claimer),
    data: {
      seatId: seat.id,
      purchaseId: purchase.id,
      courseId: course.id,
      courseTitle: course.title,
      seatsLeft,
      url: "/team",
    },
    idempotencyKey: notificationKey(db, "seat-claimed", seat.id),
  });
}
