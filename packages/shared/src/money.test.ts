import { describe, expect, it } from "vitest";
import { convertAmount, floorCents, money, toAmountString } from "./money";
import { amountSchema, convertSchema, isoDateSchema } from "./schemas";

describe("convertAmount", () => {
  const rate = money("26.5"); // 1 USD = 26.5 ZiG

  it("multiplies USD into ZiG and divides ZiG into USD, at the same quoted rate", () => {
    expect(toAmountString(convertAmount(money("100"), "USD", "ZiG", rate))).toBe("2650.00");
    expect(toAmountString(convertAmount(money("2650"), "ZiG", "USD", rate))).toBe("100.00");
  });

  it("rounds down to the cent, so a conversion never creates money", () => {
    // 100 / 26.5 = 3.7735...
    expect(toAmountString(convertAmount(money("100"), "ZiG", "USD", rate))).toBe("3.77");
    expect(toAmountString(convertAmount(money("0.01"), "ZiG", "USD", rate))).toBe("0.00");
    expect(toAmountString(convertAmount(money("1.99"), "USD", "ZiG", money("0.333")))).toBe("0.66");
  });
});

describe("convertSchema", () => {
  const ok = { fromCurrency: "USD", toCurrency: "ZiG", amount: "10", zigPerUsd: "26.5", convertedOn: "2026-11-30" };
  it("accepts a normal conversion", () => expect(convertSchema.safeParse(ok).success).toBe(true));
  it("rejects same-currency, zero or malformed rates", () => {
    expect(convertSchema.safeParse({ ...ok, toCurrency: "USD" }).success).toBe(false);
    expect(convertSchema.safeParse({ ...ok, zigPerUsd: "0" }).success).toBe(false);
    expect(convertSchema.safeParse({ ...ok, zigPerUsd: "-2" }).success).toBe(false);
    expect(convertSchema.safeParse({ ...ok, zigPerUsd: "1.123456789" }).success).toBe(false);
  });
});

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
