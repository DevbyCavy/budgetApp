import { and, eq, gt, gte, inArray, sql } from "drizzle-orm";
import { money, toAmountString, type Currency } from "@budget/shared";
import type { Executor } from "../db/client";
import { goalContributions, goals, goalWithdrawals } from "../db/schema";
import { estimateGoalDate } from "../allocation";

export type GoalRow = typeof goals.$inferSelect;

export interface GoalWithSaved extends GoalRow {
  /** Contributions minus unrepaid withdrawals. */
  saved: string;
  /** Contribution amounts from the last 3 months, for the estimated date. */
  recentContributions: string[];
}

/** The user's goals with derived saved amounts, optionally limited to one currency or one goal. */
export async function loadGoals(
  db: Executor,
  userId: string,
  filter: { currency?: Currency; goalId?: string } = {},
): Promise<GoalWithSaved[]> {
  const rows = await db
    .select()
    .from(goals)
    .where(
      and(
        eq(goals.userId, userId),
        filter.currency ? eq(goals.currency, filter.currency) : undefined,
        filter.goalId ? eq(goals.id, filter.goalId) : undefined,
      ),
    )
    .orderBy(goals.createdAt);
  if (rows.length === 0) return [];
  const ids = rows.map((g) => g.id);

  const [contributed, owed, recent] = await Promise.all([
    db
      .select({ goalId: goalContributions.goalId, total: sql<string>`sum(${goalContributions.amount})` })
      .from(goalContributions)
      .where(inArray(goalContributions.goalId, ids))
      .groupBy(goalContributions.goalId),
    db
      .select({
        goalId: goalWithdrawals.goalId,
        total: sql<string>`sum(${goalWithdrawals.amount} - ${goalWithdrawals.amountRepaid})`,
      })
      .from(goalWithdrawals)
      .where(inArray(goalWithdrawals.goalId, ids))
      .groupBy(goalWithdrawals.goalId),
    db
      .select({ goalId: goalContributions.goalId, amount: goalContributions.amount })
      .from(goalContributions)
      .where(
        and(inArray(goalContributions.goalId, ids), gte(goalContributions.createdAt, sql`now() - interval '3 months'`)),
      ),
  ]);

  const contributedBy = new Map(contributed.map((r) => [r.goalId, r.total]));
  const owedBy = new Map(owed.map((r) => [r.goalId, r.total]));
  return rows.map((g) => ({
    ...g,
    saved: toAmountString(money(contributedBy.get(g.id) ?? 0).minus(owedBy.get(g.id) ?? 0)),
    recentContributions: recent.filter((r) => r.goalId === g.id).map((r) => r.amount),
  }));
}

/** Withdrawals not yet fully repaid, for goals in one currency. */
export function loadOpenWithdrawals(db: Executor, userId: string, currency: Currency) {
  return db
    .select({
      id: goalWithdrawals.id,
      goalId: goalWithdrawals.goalId,
      amount: goalWithdrawals.amount,
      amountRepaid: goalWithdrawals.amountRepaid,
      withdrawnOn: goalWithdrawals.withdrawnOn,
    })
    .from(goalWithdrawals)
    .innerJoin(goals, eq(goals.id, goalWithdrawals.goalId))
    .where(
      and(eq(goals.userId, userId), eq(goals.currency, currency), gt(goalWithdrawals.amount, goalWithdrawals.amountRepaid)),
    );
}

/** Undated goals get an estimated date; dated goals are tracked against their target instead. */
export function estimatedDateFor(g: GoalWithSaved, today: string): string | null {
  if (g.targetDate || g.status !== "active") return null;
  return estimateGoalDate({ price: g.price, saved: g.saved, contributionsLast3Months: g.recentContributions, today });
}

export function goalView(g: GoalWithSaved, today: string) {
  const saved = money(g.saved);
  const remaining = money(g.price).minus(saved);
  return {
    id: g.id,
    name: g.name,
    price: g.price,
    currency: g.currency,
    priorityWeight: g.priorityWeight,
    targetDate: g.targetDate,
    status: g.status,
    saved: g.saved,
    remaining: toAmountString(remaining.gt(0) ? remaining : money(0)),
    progressPct: Math.min(100, saved.div(g.price).times(100).floor().toNumber()),
    estimatedDate: estimatedDateFor(g, today),
  };
}
