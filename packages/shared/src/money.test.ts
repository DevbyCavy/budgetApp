import { describe, expect, it } from "vitest";
import { isoDateSchema } from "./schemas";
import { floorCents, money, toAmountString } from "./money";
import { amountSchema } from "./schemas";

describe("money helpers", () => {
  it("avoids float error", () => {
    expect(toAmountString(money("0.1").plus("0.2"))).toBe("0.30");
  });

  it("floors to cents", () => {
    expect(toAmountString(floorCents(money("10").div(3)))).toBe("3.33");
  });
});

describe("amountSchema", () => {
  it("accepts valid amounts", () => {
    expect(amountSchema.safeParse("1500").success).toBe(true);
    expect(amountSchema.safeParse("12.5").success).toBe(true);
  });

  it("rejects zero, negatives and extra decimals", () => {
    expect(amountSchema.safeParse("0").success).toBe(false);
    expect(amountSchema.safeParse("-5").success).toBe(false);
    expect(amountSchema.safeParse("1.234").success).toBe(false);
  });
});

describe("isoDateSchema", () => {
  it("accepts real dates, including 29 February in a leap year", () => {
    for (const d of ["2026-11-30", "2028-02-29", "2026-12-31", "2026-01-01"]) expect(isoDateSchema.safeParse(d).success).toBe(true);
  });

  it("rejects dates that don't exist or are out of range", () => {
    for (const d of ["2026-02-29", "2026-02-31", "2026-13-01", "2026-00-10", "2026-04-31", "0000-01-01", "2026-1-5", "yesterday"]) {
      expect(isoDateSchema.safeParse(d).success).toBe(false);
    }
  });
});
