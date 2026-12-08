import { describe, it, expect, beforeEach } from "vitest";
import { eq } from "drizzle-orm";
import { createTestDb, seedBaseData } from "~/test/setup";
import * as schema from "~/db/schema";
import { UserRole } from "~/db/schema";
import { enrollUser, redeemCoupon } from "./enrollments.server";
import { approveRefundRequest, raiseRefundRequest } from "./refunds.server";
import { fakeNotifications } from "~/lib/notifications.fake.server";

type TestDb = ReturnType<typeof createTestDb>;

const NOW = new Date("2026-10-06T12:00:00.000Z");

let db: TestDb;
let base: ReturnType<typeof seedBaseData>;

beforeEach(() => {
  db = createTestDb();
  base = seedBaseData(db);
});

function buyForSelf(userId: number) {
  return db
    .insert(schema.purchases)
    .values({
      userId,
      courseId: base.course.id,
      amountPaid: 7900,
      createdAt: NOW.toISOString(),
    })
    .returning()
    .get();
}

async function refund(purchaseId: number, buyerId: number) {
  const raised = await raiseRefundRequest(
    db,
    fakeNotifications(),
    purchaseId,
    buyerId,
    "Not for me.",
    NOW
  );
  if (!raised.ok) throw new Error(raised.error);
  const platformAdmin = db
    .insert(schema.users)
    .values({
      name: "Pat Admin",
      email: "pat@example.com",
      role: UserRole.Admin,
    })
    .returning()
    .get();
  const approved = await approveRefundRequest(
    db,
    fakeNotifications(),
    raised.refundRequestId,
    platformAdmin.id,
    null,
    NOW
  );
  if (!approved.ok) throw new Error(approved.error);
}

describe("Enrollment from an Individual Purchase", () => {
  it("enrolls the Student in the course from now", () => {
    const result = enrollUser(db, base.user.id, base.course.id, NOW);

    expect(result).toMatchObject({
      ok: true,
      enrollment: {
        userId: base.user.id,
        courseId: base.course.id,
        enrolledAt: NOW.toISOString(),
      },
    });
  });

  it("refuses a Student who is already enrolled", () => {
    enrollUser(db, base.user.id, base.course.id, NOW);

    expect(enrollUser(db, base.user.id, base.course.id, NOW)).toMatchObject({
      ok: false,
      status: 409,
    });
  });

  it("lets a Lapsed Student enroll again", async () => {
    const first = buyForSelf(base.user.id);
    enrollUser(db, base.user.id, base.course.id, NOW);
    await refund(first.id, base.user.id);

    buyForSelf(base.user.id);
    const again = enrollUser(db, base.user.id, base.course.id, NOW);

    expect(again).toMatchObject({
      ok: true,
      enrollment: { userId: base.user.id, courseId: base.course.id },
    });
  });

  it("refuses a course that does not exist", () => {
    expect(enrollUser(db, base.user.id, 9999, NOW)).toMatchObject({
      ok: false,
      status: 404,
    });
  });
});

function buySeats(
  buyerId: number,
  seats: number,
  country: string | null = null
) {
  const team = db.insert(schema.teams).values({}).returning().get();
  const purchase = db
    .insert(schema.purchases)
    .values({
      userId: buyerId,
      courseId: base.course.id,
      amountPaid: 7900 * seats,
      country,
      createdAt: NOW.toISOString(),
    })
    .returning()
    .get();
  const codes = Array.from({ length: seats }, (_, i) => {
    const code = `SEAT-${purchase.id}-${i}`;
    db.insert(schema.coupons)
      .values({
        teamId: team.id,
        courseId: base.course.id,
        code,
        purchaseId: purchase.id,
      })
      .run();
    return code;
  });
  return { purchase, codes };
}

function addStudent(name: string) {
  return db
    .insert(schema.users)
    .values({
      name,
      email: `${name.toLowerCase()}@example.com`,
      role: UserRole.Student,
    })
    .returning()
    .get();
}

function getSeat(code: string) {
  return db
    .select()
    .from(schema.coupons)
    .where(eq(schema.coupons.code, code))
    .get();
}

describe("claiming a Seat on a Team Licence", () => {
  it("enrolls the Student and marks the Seat claimed by them from now", () => {
    const buyer = addStudent("Tina");
    const { codes } = buySeats(buyer.id, 2);

    const result = redeemCoupon(db, codes[0], base.user.id, "", NOW);

    expect(result).toMatchObject({
      ok: true,
      enrollment: {
        userId: base.user.id,
        courseId: base.course.id,
        enrolledAt: NOW.toISOString(),
      },
    });
    expect(getSeat(codes[0])).toMatchObject({
      redeemedByUserId: base.user.id,
      redeemedAt: NOW.toISOString(),
    });
  });

  it("refuses a Seat on hold while its Team Licence has an Open Refund Request", async () => {
    const buyer = addStudent("Tina");
    const { purchase, codes } = buySeats(buyer.id, 2);
    const raised = await raiseRefundRequest(
      db,
      fakeNotifications(),
      purchase.id,
      buyer.id,
      "Too many.",
      NOW
    );
    if (!raised.ok) throw new Error(raised.error);

    expect(redeemCoupon(db, codes[0], base.user.id, "", NOW)).toMatchObject({
      ok: false,
      error:
        "This seat can't be claimed right now. Ask the person who shared it with you.",
    });
    expect(getSeat(codes[0])?.redeemedByUserId).toBeNull();
  });

  it("refuses a Seat whose Team Licence was refunded", async () => {
    const buyer = addStudent("Tina");
    const { purchase, codes } = buySeats(buyer.id, 2);
    await refund(purchase.id, buyer.id);

    expect(redeemCoupon(db, codes[0], base.user.id, "", NOW)).toMatchObject({
      ok: false,
      error:
        "This seat is no longer available. Ask the person who shared it with you.",
    });
  });

  it("refuses a Seat someone has already claimed", () => {
    const buyer = addStudent("Tina");
    const { codes } = buySeats(buyer.id, 2);
    redeemCoupon(db, codes[0], addStudent("Ben").id, "", NOW);

    expect(redeemCoupon(db, codes[0], base.user.id, "", NOW)).toMatchObject({
      ok: false,
      error: "Coupon has already been redeemed",
    });
  });

  it("leaves the Seat unclaimed for a Student who is already enrolled", () => {
    const buyer = addStudent("Tina");
    const { codes } = buySeats(buyer.id, 2);
    enrollUser(db, base.user.id, base.course.id, NOW);

    expect(redeemCoupon(db, codes[0], base.user.id, "", NOW)).toMatchObject({
      ok: false,
      error: "You are already enrolled in this course",
    });
    expect(getSeat(codes[0])?.redeemedByUserId).toBeNull();
  });

  it("refuses a Student outside the buyer's country", () => {
    const buyer = addStudent("Tina");
    const { codes } = buySeats(buyer.id, 2, "NL");

    expect(redeemCoupon(db, codes[0], base.user.id, "IN", NOW)).toMatchObject({
      ok: false,
      error:
        "This coupon can only be redeemed from the same country as the purchaser",
    });
    expect(redeemCoupon(db, codes[0], base.user.id, "NL", NOW).ok).toBe(true);
  });

  it("lets a Lapsed Student claim a Seat", async () => {
    const own = buyForSelf(base.user.id);
    enrollUser(db, base.user.id, base.course.id, NOW);
    await refund(own.id, base.user.id);
    const { codes } = buySeats(addStudent("Tina").id, 2);

    expect(redeemCoupon(db, codes[0], base.user.id, "", NOW)).toMatchObject({
      ok: true,
      enrollment: { userId: base.user.id, courseId: base.course.id },
    });
  });
});
