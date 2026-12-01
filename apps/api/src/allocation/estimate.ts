import { money, sum } from "@budget/shared";
import { addDays } from "./dates";

const DAYS_PER_MONTH = 365.25 / 12;
/** Beyond this an estimate means nothing, and far enough out it overflows a Date (it used to throw). */
const MAX_DAYS = Math.round(100 * 365.25);

/**
 * Estimated date a goal without a target date will be funded, from the average
 * monthly contribution over the last 3 months. Computed on read, never stored.
 * Returns null when there's nothing to extrapolate from, or when it's over 100 years away.
 */
export function estimateGoalDate(params: {
  price: string;
  saved: string;
  contributionsLast3Months: string[];
  today: string;
}): string | null {
  const remaining = money(params.price).minus(params.saved);
  if (remaining.lte(0)) return params.today;
  const avgMonthly = sum(params.contributionsLast3Months.map((a) => money(a))).div(3);
  if (avgMonthly.lte(0)) return null;
  const days = remaining.div(avgMonthly).times(DAYS_PER_MONTH).ceil();
  if (days.gt(MAX_DAYS)) return null;
  return addDays(params.today, days.toNumber());
}
