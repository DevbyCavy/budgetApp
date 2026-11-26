import { describe, expect, it } from "vitest";
import { money, sum } from "@budget/shared";
import { allocateIncome, type AllocationInput, type AllocationResult, type GoalState } from "./engine";
import { estimateGoalDate } from "./estimate";
import { wholeMonthsBetween } from "./dates";

const TODAY = "2026-10-19";

function goal(id: string, overrides: Partial<GoalState> = {}): GoalState {
  return { id, currency: "USD", price: "1000", priorityWeight: 1, targetDate: null, status: "active", saved: "0", ...overrides };
}

function input(overrides: Partial<AllocationInput> = {}): AllocationInput {
  return {
    income: { amount: "1000", currency: "USD" },
    today: TODAY,
    essentialsAmount: "0",
    goalsSharePct: 100,
    emergencyFund: null,
    goals: [],
    withdrawals: [],
    ...overrides,
  };
}

/** Runs the engine and checks the invariant: the parts add up to the income exactly. */
function run(i: AllocationInput): AllocationResult {
  const r = allocateIncome(i);
  const parts = [r.essentials, r.emergencyFund, r.free, ...r.repayments.map((x) => x.amount), ...r.goals.map((x) => x.amount)];
  expect(sum(parts.map((p) => money(p))).toFixed(2)).toBe(money(i.income.amount).toFixed(2));
  for (const p of parts) expect(p).toMatch(/^\d+\.\d{2}$/);
  return r;
}

const goalAmounts = (r: AllocationResult) => Object.fromEntries(r.goals.map((g) => [g.goalId, g.amount]));

describe("allocation order", () => {
  it("reserves essentials, tops up the fund, splits the goals share, leaves the rest free", () => {
    const r = run(
      input({
        essentialsAmount: "300",
        emergencyFund: { target: "500", saved: "400" },
        goalsSharePct: 50,
        goals: [goal("a", { priorityWeight: 3 }), goal("b", { priorityWeight: 1 })],
      }),
    );
    expect(r.essentials).toBe("300.00");
    expect(r.emergencyFund).toBe("100.00");
    expect(goalAmounts(r)).toEqual({ a: "225.00", b: "75.00" });
    expect(r.free).toBe("300.00");
    expect(r.events.emergencyFundFilled).toBe(true);
  });

  it("caps essentials at the income", () => {
    const r = run(input({ income: { amount: "100", currency: "USD" }, essentialsAmount: "300", goals: [goal("a")] }));
    expect(r.essentials).toBe("100.00");
    expect(goalAmounts(r)).toEqual({ a: "0.00" });
  });
});

describe("emergency fund", () => {
  it("takes everything left when the shortfall is bigger (partly filled fund)", () => {
    const r = run(
      input({ income: { amount: "200", currency: "USD" }, emergencyFund: { target: "1000", saved: "300" }, goals: [goal("a")] }),
    );
    expect(r.emergencyFund).toBe("200.00");
    expect(r.events.emergencyFundFilled).toBe(false);
    expect(goalAmounts(r)).toEqual({ a: "0.00" });
  });

  it("takes nothing when already full", () => {
    const r = run(input({ emergencyFund: { target: "500", saved: "600" }, goals: [goal("a")] }));
    expect(r.emergencyFund).toBe("0.00");
    expect(r.events.emergencyFundFilled).toBe(false);
  });
});

describe("withdrawal repayments", () => {
  it("repays several partly repaid withdrawals oldest first until the money runs out", () => {
    const r = run(
      input({
        income: { amount: "100", currency: "USD" },
        goals: [goal("a", { saved: "100" }), goal("z", { currency: "ZiG" })],
        withdrawals: [
          { id: "w2", goalId: "a", amount: "80", amountRepaid: "0", withdrawnOn: "2026-09-01" },
          { id: "w3", goalId: "a", amount: "50", amountRepaid: "50", withdrawnOn: "2026-07-01" },
          { id: "w1", goalId: "a", amount: "100", amountRepaid: "40", withdrawnOn: "2026-08-01" },
          { id: "wz", goalId: "z", amount: "500", amountRepaid: "0", withdrawnOn: "2026-01-01" },
        ],
      }),
    );
    expect(r.repayments).toEqual([
      { withdrawalId: "w1", goalId: "a", amount: "60.00", fullyRepaid: true },
      { withdrawalId: "w2", goalId: "a", amount: "40.00", fullyRepaid: false },
    ]);
    expect(goalAmounts(r)).toEqual({ a: "0.00" });
  });

  it("counts repayments toward the goal before the deadline maths", () => {
    // Saved 400 + 200 repaid = 600 of 900; 3 months left → required 100.
    const r = run(
      input({
        income: { amount: "400", currency: "USD" },
        goals: [goal("a", { price: "900", saved: "400", targetDate: "2027-01-19" }), goal("b", { priorityWeight: 3 })],
        withdrawals: [{ id: "w1", goalId: "a", amount: "200", amountRepaid: "0", withdrawnOn: "2026-09-01" }],
      }),
    );
    expect(r.repayments.map((x) => x.amount)).toEqual(["200.00"]);
    expect(goalAmounts(r)).toEqual({ a: "100.00", b: "100.00" });
    expect(r.overrides).toEqual([{ goalId: "a", weightedShare: "50.00", required: "100.00", allocated: "100.00" }]);
  });
});

describe("goals by weight", () => {
  it("normalises weights that don't add up to 100", () => {
    const r = run(input({ income: { amount: "100", currency: "USD" }, goals: [goal("a"), goal("b"), goal("c", { priorityWeight: 2 })] }));
    expect(goalAmounts(r)).toEqual({ a: "25.00", b: "25.00", c: "50.00" });
  });

  it("rounds to cents and puts the leftover cents in free money", () => {
    const r = run(
      input({
        income: { amount: "100", currency: "USD" },
        goals: [goal("a", { priorityWeight: 30 }), goal("b", { priorityWeight: 30 }), goal("c", { priorityWeight: 30 })],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "33.33", b: "33.33", c: "33.33" });
    expect(r.free).toBe("0.01");
  });

  it("rounds the goals share itself down to cents", () => {
    const r = run(input({ income: { amount: "10.05", currency: "USD" }, goalsSharePct: 33, goals: [goal("a")] }));
    expect(goalAmounts(r)).toEqual({ a: "3.31" });
    expect(r.free).toBe("6.74");
  });

  it("never gives a goal more than it still needs; the excess goes to the others", () => {
    const r = run(input({ income: { amount: "200", currency: "USD" }, goals: [goal("a", { price: "100", saved: "50" }), goal("b")] }));
    expect(goalAmounts(r)).toEqual({ a: "50.00", b: "150.00" });
    expect(r.events.goalsAchieved).toEqual(["a"]);
  });

  it("sends the excess to free money when every goal is fully funded", () => {
    const r = run(input({ income: { amount: "200", currency: "USD" }, goals: [goal("a", { price: "50" })] }));
    expect(goalAmounts(r)).toEqual({ a: "50.00" });
    expect(r.free).toBe("150.00");
  });

  it("skips paused goals, achieved goals and goals in another currency", () => {
    const r = run(
      input({
        income: { amount: "100", currency: "USD" },
        goals: [goal("a"), goal("p", { status: "paused" }), goal("x", { status: "achieved" }), goal("z", { currency: "ZiG" })],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "100.00" });
  });

  it("leaves everything free when there are no goals", () => {
    const r = run(input({ income: { amount: "100", currency: "USD" } }));
    expect(r.goals).toEqual([]);
    expect(r.free).toBe("100.00");
  });
});

describe("deadline override", () => {
  it("raises a goal behind schedule to its required amount, taken from the others", () => {
    // a: 900 over 3 months → 300 required; weighted share would only be 100.
    const r = run(
      input({
        income: { amount: "400", currency: "USD" },
        goals: [goal("a", { price: "900", targetDate: "2027-01-19" }), goal("b", { priorityWeight: 3 })],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "300.00", b: "100.00" });
    expect(r.goals.find((g) => g.goalId === "a")!.boosted).toBe(true);
    expect(r.overrides).toEqual([{ goalId: "a", weightedShare: "100.00", required: "300.00", allocated: "300.00" }]);
  });

  it("does nothing when the weighted share already covers the required amount", () => {
    const r = run(
      input({
        income: { amount: "400", currency: "USD" },
        goals: [goal("a", { price: "300", targetDate: "2027-01-19" }), goal("b")],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "200.00", b: "200.00" });
    expect(r.overrides).toEqual([]);
  });

  it("funds the nearest target date first when two goals are behind and money is short", () => {
    // a needs 300/month (3 months), b needs 500/month (2 months); only 600 available.
    const r = run(
      input({
        income: { amount: "600", currency: "USD" },
        goals: [
          goal("a", { price: "900", targetDate: "2027-01-19" }),
          goal("b", { price: "1000", targetDate: "2026-12-19" }),
          goal("c"),
        ],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "100.00", b: "500.00", c: "0.00" });
    expect(r.overrides.map((o) => o.goalId)).toEqual(["b"]);
  });

  it("re-checks other dated goals after taking money for the behind ones", () => {
    // a needs 200 (behind at 100). Funding it leaves b with 50, below its 60 required.
    const r = run(
      input({
        income: { amount: "300", currency: "USD" },
        goals: [
          goal("a", { price: "400", targetDate: "2026-12-19" }),
          goal("b", { price: "60", targetDate: "2026-11-19" }),
          goal("c"),
        ],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "200.00", b: "60.00", c: "40.00" });
    expect(r.events.goalsAchieved).toEqual(["b"]);
  });

  it("treats a past-due target as needing the full remainder now", () => {
    const r = run(
      input({
        income: { amount: "500", currency: "USD" },
        goals: [goal("a", { price: "300", targetDate: "2026-09-01" }), goal("b")],
      }),
    );
    expect(goalAmounts(r)).toEqual({ a: "300.00", b: "200.00" });
    expect(r.events.goalsAchieved).toEqual(["a"]);
  });
});

describe("dates", () => {
  it("counts whole calendar months", () => {
    expect(wholeMonthsBetween("2026-10-19", "2027-01-19")).toBe(3);
    expect(wholeMonthsBetween("2026-10-19", "2027-01-18")).toBe(2);
    expect(wholeMonthsBetween("2026-10-19", "2026-09-01")).toBe(-2);
  });
});

describe("estimateGoalDate", () => {
  it("projects from the 3-month average contribution", () => {
    // 600 left at 100/month → 6 months → 183 days.
    expect(estimateGoalDate({ price: "1000", saved: "400", contributionsLast3Months: ["100", "150", "50"], today: TODAY })).toBe(
      "2027-04-20",
    );
  });

  it("returns null with no contributions", () => {
    expect(estimateGoalDate({ price: "1000", saved: "0", contributionsLast3Months: [], today: TODAY })).toBeNull();
  });

  it("returns today when already funded", () => {
    expect(estimateGoalDate({ price: "1000", saved: "1000", contributionsLast3Months: [], today: TODAY })).toBe(TODAY);
  });
});
