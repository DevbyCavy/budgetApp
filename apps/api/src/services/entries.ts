import { and, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { max, money, toAmountString, ZERO, type Money, type UpdateExpense } from "@budget/shared";
import type { Db, Tx } from "../db/client";
import { categories, expenseEntries, goalContributions, goals, goalWithdrawals, incomeEntries, wallets } from "../db/schema";
import type { User } from "../http/auth";
import { badRequest, dbError, HttpError, notFound } from "../http/errors";
import { fundSavedByCurrency } from "./fund";
import { loadGoals } from "./goals";

/** A malformed id in the URL is a 404, not a database error. */
function rethrowBadUuid(what: string) {
  return (err: unknown): never => {
    if (dbError(err).code === "22P02") throw notFound(what);
    throw err;
  };
}

const cannotUndo = (message: string) => new HttpError(409, "cannot_undo", message);

/**
 * Undoes a logged income: reverses exactly the split it made (stored on the income) and deletes it.
 *
 * Only when nothing has built on it since, so the reversal is exact and no balance goes negative:
 * - it's the most recent income in its wallet (later incomes were split assuming it existed);
 * - its spendable part (essentials + free money) is still in the wallet;
 * - the money it put into goals and the fund is still there (not withdrawn since).
 * Every check runs before any change, so it's all or nothing. Fixing a wrong income is
 * "undo, then log it again".
 */
export async function undoIncome(db: Db, user: User, incomeId: string) {
  return db.transaction(async (tx) => {
    const [income] = await tx
      .select()
      .from(incomeEntries)
      .where(and(eq(incomeEntries.id, incomeId), eq(incomeEntries.userId, user.id)))
      .catch(rethrowBadUuid("Income"));
    if (!income) throw notFound("Income");

    // Lock the wallet first, the same order as income allocation.
    const [wallet] = await tx.select().from(wallets).where(eq(wallets.id, income.walletId)).for("update");
    const a = income.allocation;
    if (!a) throw cannotUndo("This income was logged before undo was available, so its split wasn't recorded.");

    // Compared inside Postgres: created_at has microseconds, a JS Date only milliseconds, so
    // passing income.createdAt back in would make the income look newer than itself.
    const [newer] = await tx
      .select({ id: incomeEntries.id })
      .from(incomeEntries)
      .where(
        and(
          eq(incomeEntries.walletId, income.walletId),
          ne(incomeEntries.id, income.id),
          gt(incomeEntries.createdAt, sql`(select created_at from income_entries where id = ${income.id})`),
        ),
      )
      .limit(1);
    if (newer) {
      throw cannotUndo(`Only your most recent ${wallet!.currency} income can be undone. Undo the newer ones first.`);
    }

    const spendable = money(a.essentials).plus(a.free);
    if (money(wallet!.balance).lt(spendable)) {
      throw cannotUndo(
        `${toAmountString(spendable)} ${wallet!.currency} of this income was spendable, but only ` +
          `${toAmountString(max(ZERO, money(wallet!.balance)))} is left in the wallet. Some of it has been spent.`,
      );
    }

    // What each goal got from it: its share plus any withdrawals it repaid.
    const perGoal = new Map<string, Money>();
    for (const g of a.goals) perGoal.set(g.goalId, (perGoal.get(g.goalId) ?? ZERO).plus(g.amount));
    for (const r of a.repayments) perGoal.set(r.goalId, (perGoal.get(r.goalId) ?? ZERO).plus(r.amount));
    const goalRows = perGoal.size ? await loadGoals(tx, user.id, { currency: wallet!.currency }) : [];
    for (const [goalId, amount] of perGoal) {
      const g = goalRows.find((x) => x.id === goalId);
      if (g && money(g.saved).lt(amount)) {
        throw cannotUndo(`Money from this income has since been withdrawn from "${g.name}".`);
      }
    }
    if (money(a.emergencyFund).gt(0)) {
      const fundSaved = (await fundSavedByCurrency(tx, user.id, wallet!.currency)).get(wallet!.currency) ?? ZERO;
      if (fundSaved.lt(a.emergencyFund)) throw cannotUndo("Money from this income has since been withdrawn from the emergency fund.");
    }

    // All checks passed: reverse it.
    for (const r of a.repayments) {
      await tx
        .update(goalWithdrawals)
        .set({ amountRepaid: sql`${goalWithdrawals.amountRepaid} - ${r.amount}`, repaidAt: null })
        .where(eq(goalWithdrawals.id, r.withdrawalId));
    }
    await tx.delete(goalContributions).where(eq(goalContributions.incomeEntryId, income.id));
    // Its emergency-fund contribution goes with it (ON DELETE CASCADE).
    await tx.delete(incomeEntries).where(eq(incomeEntries.id, income.id));
    const [updated] = await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} - ${toAmountString(spendable)}` })
      .where(eq(wallets.id, wallet!.id))
      .returning();

    // A goal this income completed is no longer complete.
    if (perGoal.size) {
      const after = await loadGoals(tx, user.id, { currency: wallet!.currency });
      const reopened = after.filter((g) => perGoal.has(g.id) && g.status === "achieved" && money(g.saved).lt(g.price)).map((g) => g.id);
      if (reopened.length) await tx.update(goals).set({ status: "active" }).where(inArray(goals.id, reopened));
    }

    return { undone: income.id, walletBalance: updated!.balance };
  });
}

/** Loads one expense of the user's, with its wallet locked. */
async function lockedExpense(tx: Tx, user: User, expenseId: string) {
  const [expense] = await tx
    .select()
    .from(expenseEntries)
    .where(and(eq(expenseEntries.id, expenseId), eq(expenseEntries.userId, user.id)))
    .catch(rethrowBadUuid("Expense"));
  if (!expense) throw notFound("Expense");
  const [wallet] = await tx.select().from(wallets).where(eq(wallets.id, expense.walletId)).for("update");
  return { expense, wallet: wallet! };
}

/**
 * Edits an expense. A new amount adjusts the wallet by the difference, and like a new expense it
 * can't take the balance below zero. A new category must be the user's and in the same currency.
 */
export async function updateExpense(db: Db, user: User, expenseId: string, changes: UpdateExpense) {
  return db.transaction(async (tx) => {
    const { expense, wallet } = await lockedExpense(tx, user, expenseId);
    if (changes.categoryId) {
      const [category] = await tx
        .select()
        .from(categories)
        .where(and(eq(categories.id, changes.categoryId), eq(categories.userId, user.id)));
      if (!category) throw notFound("Category");
      if (category.currency !== wallet.currency) {
        throw badRequest("currency_mismatch", `This category is in ${category.currency}, the expense is in ${wallet.currency}`);
      }
    }
    const diff = changes.amount ? money(changes.amount).minus(expense.amount) : ZERO;
    if (diff.gt(wallet.balance)) {
      const available = toAmountString(max(ZERO, money(wallet.balance).plus(expense.amount)));
      throw badRequest("insufficient_funds", `At most ${available} ${wallet.currency} is available for this expense`);
    }
    const [updatedExpense] = await tx.update(expenseEntries).set(changes).where(eq(expenseEntries.id, expense.id)).returning();
    const [updatedWallet] = await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} - ${toAmountString(diff)}` })
      .where(eq(wallets.id, wallet.id))
      .returning();
    return { expense: updatedExpense!, walletBalance: updatedWallet!.balance };
  });
}

/** Deletes an expense and gives its amount back to the wallet. */
export async function deleteExpense(db: Db, user: User, expenseId: string) {
  return db.transaction(async (tx) => {
    const { expense, wallet } = await lockedExpense(tx, user, expenseId);
    await tx.delete(expenseEntries).where(eq(expenseEntries.id, expense.id));
    const [updated] = await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} + ${expense.amount}` })
      .where(eq(wallets.id, wallet.id))
      .returning();
    return { deleted: expense.id, walletBalance: updated!.balance };
  });
}
