import { Router } from "express";
import { and, desc, eq, gte, isNull, lte, sql, type AnyColumn, type SQL } from "drizzle-orm";
import { dateRangeSchema } from "@budget/shared";
import type { Db } from "../db/client";
import {
  categories,
  currencyConversions,
  emergencyFundContributions,
  emergencyFundWithdrawals,
  expenseEntries,
  goalContributions,
  goals,
  goalWithdrawals,
  incomeEntries,
  wallets,
} from "../db/schema";

/**
 * Everything that moved the user's money, newest first, for the Activity tab:
 * income, expenses, goal and fund withdrawals, money added to goals and the fund by hand, and
 * currency conversions. (Allocation from an income isn't listed separately: the income's own
 * screen shows its split.) `?from=&to=` limit it by calendar date.
 *
 * Entries without a calendar date of their own ("Add money" moves) are dated by when they were
 * made, in the user's timezone.
 */
export function activityRouter(db: Db) {
  const r = Router();

  r.get("/", async (req, res) => {
    const { from, to } = dateRangeSchema.parse(req.query);
    const user = req.user!;
    const tz = user.timezone;
    const inRange = (col: Parameters<typeof gte>[0]) => and(from ? gte(col, from) : undefined, to ? lte(col, to) : undefined);
    const localDate = (col: AnyColumn): SQL<string> => sql<string>`to_char(${col} at time zone ${tz}, 'YYYY-MM-DD')`;

    const [income, expenses, goalOut, goalIn, fundOut, fundIn, conversions] = await Promise.all([
      db
        .select({
          id: incomeEntries.id,
          date: incomeEntries.receivedOn,
          at: incomeEntries.createdAt,
          currency: wallets.currency,
          amount: incomeEntries.amount,
          sourceType: incomeEntries.sourceType,
          note: incomeEntries.note,
        })
        .from(incomeEntries)
        .innerJoin(wallets, eq(wallets.id, incomeEntries.walletId))
        .where(and(eq(incomeEntries.userId, user.id), inRange(incomeEntries.receivedOn))),
      db
        .select({
          id: expenseEntries.id,
          date: expenseEntries.spentOn,
          at: expenseEntries.createdAt,
          currency: wallets.currency,
          amount: expenseEntries.amount,
          categoryName: categories.name,
          note: expenseEntries.note,
        })
        .from(expenseEntries)
        .innerJoin(wallets, eq(wallets.id, expenseEntries.walletId))
        .innerJoin(categories, eq(categories.id, expenseEntries.categoryId))
        .where(and(eq(expenseEntries.userId, user.id), inRange(expenseEntries.spentOn))),
      db
        .select({
          id: goalWithdrawals.id,
          date: goalWithdrawals.withdrawnOn,
          currency: goals.currency,
          amount: goalWithdrawals.amount,
          goalId: goals.id,
          goalName: goals.name,
          reason: goalWithdrawals.reason,
        })
        .from(goalWithdrawals)
        .innerJoin(goals, eq(goals.id, goalWithdrawals.goalId))
        .where(and(eq(goals.userId, user.id), inRange(goalWithdrawals.withdrawnOn))),
      db
        .select({
          id: goalContributions.id,
          date: localDate(goalContributions.createdAt),
          at: goalContributions.createdAt,
          currency: goals.currency,
          amount: goalContributions.amount,
          goalId: goals.id,
          goalName: goals.name,
        })
        .from(goalContributions)
        .innerJoin(goals, eq(goals.id, goalContributions.goalId))
        // Only money added by hand; an income's share shows on the income.
        .where(and(eq(goals.userId, user.id), isNull(goalContributions.incomeEntryId), inRange(localDate(goalContributions.createdAt)))),
      db
        .select({
          id: emergencyFundWithdrawals.id,
          date: emergencyFundWithdrawals.withdrawnOn,
          at: emergencyFundWithdrawals.createdAt,
          currency: emergencyFundWithdrawals.currency,
          amount: emergencyFundWithdrawals.amount,
          reason: emergencyFundWithdrawals.reason,
        })
        .from(emergencyFundWithdrawals)
        .where(and(eq(emergencyFundWithdrawals.userId, user.id), inRange(emergencyFundWithdrawals.withdrawnOn))),
      db
        .select({
          id: emergencyFundContributions.id,
          date: localDate(emergencyFundContributions.createdAt),
          at: emergencyFundContributions.createdAt,
          currency: emergencyFundContributions.currency,
          amount: emergencyFundContributions.amount,
        })
        .from(emergencyFundContributions)
        .where(
          and(
            eq(emergencyFundContributions.userId, user.id),
            isNull(emergencyFundContributions.incomeEntryId),
            inRange(localDate(emergencyFundContributions.createdAt)),
          ),
        ),
      db
        .select()
        .from(currencyConversions)
        .where(and(eq(currencyConversions.userId, user.id), inRange(currencyConversions.convertedOn)))
        .orderBy(desc(currencyConversions.createdAt)),
    ]);

    const items = [
      ...income.map((i) => ({ kind: "income" as const, ...i })),
      ...expenses.map((e) => ({ kind: "expense" as const, ...e })),
      ...goalOut.map((w) => ({ kind: "goal_withdrawal" as const, at: null, ...w })),
      ...goalIn.map((c) => ({ kind: "goal_add" as const, ...c })),
      ...fundOut.map((w) => ({ kind: "fund_withdrawal" as const, ...w })),
      ...fundIn.map((c) => ({ kind: "fund_add" as const, ...c })),
      ...conversions.map(({ userId: _userId, convertedOn, createdAt, ...c }) => ({
        kind: "conversion" as const,
        date: convertedOn,
        at: createdAt,
        currency: c.fromCurrency,
        amount: c.fromAmount,
        ...c,
      })),
    ];
    // Newest date first; within a day, the most recently made first.
    items.sort((a, b) => b.date.localeCompare(a.date) || (b.at?.getTime() ?? 0) - (a.at?.getTime() ?? 0));
    res.json(items.map(({ at: _at, ...item }) => item));
  });

  return r;
}
