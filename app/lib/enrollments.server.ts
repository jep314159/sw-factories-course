import { and, eq } from "drizzle-orm";
import { coupons, courses, enrollments, purchases } from "~/db/schema";
import {
  getSeatAvailability,
  type Db,
  type Failure,
  type SeatAvailability,
} from "~/lib/refunds.server";

// ─── Enrollments and Seat claims ───
// The two ways a Student gains an Enrollment: an Individual Purchase, or
// claiming a Seat on a Team Licence. Every function takes the database first
// and `now` last, so tests can hand in an in-memory one and a fixed time.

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
export function enrollUser(
  db: Db,
  userId: number,
  courseId: number,
  now: Date
): EnrollResult {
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

export type RedeemResult =
  { ok: true; enrollment: Enrollment; seat: Seat } | Failure;

/** Claims a Seat on a Team Licence by its code and enrolls the Student. */
export function redeemCoupon(
  db: Db,
  code: string,
  userId: number,
  userCountry: string,
  now: Date
): RedeemResult {
  return db.transaction((tx): RedeemResult => {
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
}
