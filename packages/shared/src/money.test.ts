import { describe, expect, it } from "vitest";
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
