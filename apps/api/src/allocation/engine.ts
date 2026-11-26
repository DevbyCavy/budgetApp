import { floorCents, max, min, money, sum, toAmountString, ZERO, type Currency, type Money } from "@budget/shared";
import { wholeMonthsBetween } from "./dates";

export interface GoalState {
  id: string;
  currency: Currency;
  price: string;
  priorityWeight: number;
  targetDate: string | null;
  status: "active" | "paused" | "achieved";
  /** Contributions minus unrepaid withdrawals, derived by the caller. */
  saved: string;
}

export interface WithdrawalState {
  id: string;
  goalId: string;
  amount: string;
  amountRepaid: string;
  withdrawnOn: string;
}

export interface AllocationInput {
  income: { amount: string; currency: Currency };
  /** Today in the user's timezone, YYYY-MM-DD. */
  today: string;
  /** Amount to reserve for essentials from this income, in the income's currency. */
  essentialsAmount: string;
  goalsSharePct: number;
  /** The emergency fund in the income's currency, or null if there isn't one. */
  emergencyFund: { target: string; saved: string } | null;
  goals: GoalState[];
  withdrawals: WithdrawalState[];
}

export interface AllocationResult {
  essentials: string;
  emergencyFund: string;
  repayments: { withdrawalId: string; goalId: string; amount: string; fullyRepaid: boolean }[];
  goals: { goalId: string; amount: string; boosted: boolean }[];
  /** Deadline overrides, one per boosted goal; each should trigger a deadline_boost message. */
  overrides: { goalId: string; weightedShare: string; required: string; allocated: string }[];
  free: string;
  events: { emergencyFundFilled: boolean; goalsAchieved: string[] };
}

/**
 * Splits one income: essentials, emergency fund, withdrawal repayments, goals by weight
 * (with the deadline override), then free money. Every amount is floored to cents and
 * all leftover cents land in free money, so the parts always add up to the income.
 */
export function allocateIncome(input: AllocationInput): AllocationResult {
  const currency = input.income.currency;
  let remaining = money(input.income.amount);

  // 1. Essentials
  const essentials = min(remaining, max(ZERO, money(input.essentialsAmount)));
  remaining = remaining.minus(essentials);

  // 2. Emergency fund
  let emergencyFund = ZERO;
  let emergencyFundFilled = false;
  if (input.emergencyFund) {
    const shortfall = max(ZERO, money(input.emergencyFund.target).minus(input.emergencyFund.saved));
    emergencyFund = min(remaining, shortfall);
    emergencyFundFilled = shortfall.gt(0) && emergencyFund.eq(shortfall);
    remaining = remaining.minus(emergencyFund);
  }

  // 3. Repay withdrawals, oldest first
  const goalsInCurrency = input.goals.filter((g) => g.currency === currency);
  const savedById = new Map(goalsInCurrency.map((g) => [g.id, money(g.saved)]));
  const repayments: AllocationResult["repayments"] = [];
  const owed = input.withdrawals
    .filter((w) => savedById.has(w.goalId))
    .map((w) => ({ ...w, outstanding: money(w.amount).minus(w.amountRepaid) }))
    .filter((w) => w.outstanding.gt(0))
    .sort((a, b) => a.withdrawnOn.localeCompare(b.withdrawnOn) || a.id.localeCompare(b.id));
  for (const w of owed) {
    if (remaining.lte(0)) break;
    const pay = min(remaining, w.outstanding);
    remaining = remaining.minus(pay);
    savedById.set(w.goalId, savedById.get(w.goalId)!.plus(pay));
    repayments.push({
      withdrawalId: w.id,
      goalId: w.goalId,
      amount: toAmountString(pay),
      fullyRepaid: pay.eq(w.outstanding),
    });
  }

  // 4. Goals by weight, with the deadline override
  const pool = floorCents(remaining.times(input.goalsSharePct).div(100));
  remaining = remaining.minus(pool);
  const eligible = goalsInCurrency
    .filter((g) => g.status === "active" && g.priorityWeight > 0)
    .map((g) => {
      const need = max(ZERO, money(g.price).minus(savedById.get(g.id)!));
      const required = g.targetDate
        ? need.div(Math.max(1, wholeMonthsBetween(input.today, g.targetDate)))
        : null;
      return { ...g, need, required };
    })
    .filter((g) => g.need.gt(0));

  const plan = planGoals(pool, eligible);
  const goals: AllocationResult["goals"] = [];
  const overrides: AllocationResult["overrides"] = [];
  let allocatedToGoals = ZERO;
  for (const g of eligible) {
    const amount = floorCents(plan.amounts.get(g.id)!);
    const weightedShare = floorCents(plan.weighted.get(g.id)!);
    const boosted = plan.behind.has(g.id) && amount.gt(weightedShare);
    allocatedToGoals = allocatedToGoals.plus(amount);
    savedById.set(g.id, savedById.get(g.id)!.plus(amount));
    goals.push({ goalId: g.id, amount: toAmountString(amount), boosted });
    if (boosted) {
      overrides.push({
        goalId: g.id,
        weightedShare: toAmountString(weightedShare),
        required: toAmountString(floorCents(g.required!)),
        allocated: toAmountString(amount),
      });
    }
  }
  remaining = remaining.plus(pool.minus(allocatedToGoals));

  const touched = new Set([
    ...goals.filter((a) => money(a.amount).gt(0)).map((a) => a.goalId),
    ...repayments.map((r) => r.goalId),
  ]);
  const goalsAchieved = goalsInCurrency
    .filter((g) => touched.has(g.id) && g.status !== "achieved" && savedById.get(g.id)!.gte(g.price))
    .map((g) => g.id);

  // 5. Free money
  return {
    essentials: toAmountString(essentials),
    emergencyFund: toAmountString(emergencyFund),
    repayments,
    goals,
    overrides,
    free: toAmountString(remaining),
    events: { emergencyFundFilled, goalsAchieved },
  };
}

interface PlanGoal {
  id: string;
  priorityWeight: number;
  targetDate: string | null;
  need: Money;
  required: Money | null;
}

/** Unrounded per-goal amounts. Rounding happens once, in the caller. */
function planGoals(pool: Money, goals: PlanGoal[]) {
  const weighted = splitByWeight(pool, goals);
  const behind = new Set(goals.filter((g) => g.required && weighted.get(g.id)!.lt(g.required)).map((g) => g.id));

  if (behind.size === 0) {
    return { weighted, amounts: capAtNeed(weighted, goals), behind };
  }

  // Grow the behind set until stable: taking money for behind goals can push others behind.
  for (;;) {
    const reqTotal = sum(goals.filter((g) => behind.has(g.id)).map((g) => g.required!));
    if (reqTotal.gt(pool)) {
      // Not enough money for every goal that's behind: nearest target date first.
      const amounts = new Map(goals.map((g) => [g.id, ZERO]));
      let left = pool;
      const queue = goals
        .filter((g) => behind.has(g.id))
        .sort((a, b) => a.targetDate!.localeCompare(b.targetDate!) || b.priorityWeight - a.priorityWeight);
      for (const g of queue) {
        const give = min(left, g.required!);
        amounts.set(g.id, give);
        left = left.minus(give);
      }
      return { weighted, amounts, behind };
    }
    const others = goals.filter((g) => !behind.has(g.id));
    const otherShares = splitByWeight(pool.minus(reqTotal), others);
    const newlyBehind = others.filter((g) => g.required && otherShares.get(g.id)!.lt(g.required));
    if (newlyBehind.length === 0) {
      const amounts = new Map(goals.map((g) => [g.id, behind.has(g.id) ? g.required! : otherShares.get(g.id)!]));
      return { weighted, amounts: capAtNeed(amounts, goals), behind };
    }
    for (const g of newlyBehind) behind.add(g.id);
  }
}

function splitByWeight(pool: Money, goals: PlanGoal[]): Map<string, Money> {
  const totalWeight = goals.reduce((acc, g) => acc + g.priorityWeight, 0);
  return new Map(goals.map((g) => [g.id, totalWeight > 0 ? pool.times(g.priorityWeight).div(totalWeight) : ZERO]));
}

/** No goal gets more than it still needs; the excess goes to the others by weight, else to free money. */
function capAtNeed(amounts: Map<string, Money>, goals: PlanGoal[]): Map<string, Money> {
  const result = new Map(amounts);
  for (;;) {
    let excess = ZERO;
    for (const g of goals) {
      const a = result.get(g.id)!;
      if (a.gt(g.need)) {
        excess = excess.plus(a.minus(g.need));
        result.set(g.id, g.need);
      }
    }
    const open = goals.filter((g) => result.get(g.id)!.lt(g.need));
    if (excess.lte(0) || open.length === 0) return result;
    for (const [id, extra] of splitByWeight(excess, open)) result.set(id, result.get(id)!.plus(extra));
  }
}
