import { describe, expect, it } from "vitest";
import { estimateGoalDate } from "./estimate";

describe("estimateGoalDate", () => {
  const today = "2026-12-01";

  it("projects from the last three months' average", () => {
    // 300 left at 100/month (300 over 3 months): 3 months of 30.4375 days, rounded up to 92 days.
    expect(estimateGoalDate({ price: "500", saved: "200", contributionsLast3Months: ["100", "100", "100"], today })).toBe("2027-03-03");
  });

  it("returns null with nothing to go on, and today once it's fully saved", () => {
    expect(estimateGoalDate({ price: "500", saved: "0", contributionsLast3Months: [], today })).toBeNull();
    expect(estimateGoalDate({ price: "500", saved: "500", contributionsLast3Months: ["10"], today })).toBe(today);
  });

  it("doesn't crash when the pace is tiny next to the price", () => {
    // Found by break-ui: a goal at the schema's maximum price with a cent a month is millions of
    // years away, past what a Date can hold, and used to throw "Invalid time value".
    expect(() => estimateGoalDate({ price: "999999999999.99", saved: "0", contributionsLast3Months: ["0.01"], today })).not.toThrow();
    expect(estimateGoalDate({ price: "999999999999.99", saved: "0", contributionsLast3Months: ["0.01"], today })).toBeNull();
  });

  it("gives no date more than 100 years out", () => {
    // 1,201 months left at 1/month.
    expect(estimateGoalDate({ price: "1201", saved: "0", contributionsLast3Months: ["1", "1", "1"], today })).toBeNull();
    // 1,199 months is still a date.
    expect(estimateGoalDate({ price: "1199", saved: "0", contributionsLast3Months: ["1", "1", "1"], today })).not.toBeNull();
  });
});
