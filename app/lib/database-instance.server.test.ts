import { describe, it, expect } from "vitest";
import { createTestDb } from "~/test/setup";
import { getDatabaseInstanceId } from "./database-instance.server";

describe("getDatabaseInstanceId", () => {
  it("is stable for one database and differs between databases", () => {
    const db = createTestDb();
    const other = createTestDb();

    expect(getDatabaseInstanceId(db)).toMatch(/^[0-9a-f]{16}$/);
    expect(getDatabaseInstanceId(db)).toBe(getDatabaseInstanceId(db));
    expect(getDatabaseInstanceId(other)).not.toBe(getDatabaseInstanceId(db));
  });
});
