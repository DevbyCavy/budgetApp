import { Router } from "express";
import { and, desc, eq, gte, lt, lte, sql } from "drizzle-orm";
import {
  createCategorySchema,
  createExpenseSchema,
  createIncomeSchema,
  dateRangeSchema,
  incomeQuerySchema,
  max,
  money,
  toAmountString,
  updateExpenseSchema,
  updateIncomeSchema,
  ZERO,
} from "@budget/shared";
import type { Db } from "../db/client";
import { categories, expenseEntries, goals, incomeEntries, wallets } from "../db/schema";
import { monthStart, nextMonthStart } from "../allocation";
import { badRequest, dbError, notFound } from "../http/errors";
import { deleteExpense, undoIncome, updateExpense } from "../services/entries";
import { recordIncome } from "../services/income";

/** A malformed id in the URL is a 404, not a database error. */
const badUuidAs404 = (what: string) => (err: unknown): never => {
  if (dbError(err).code === "22P02") throw notFound(what);
  throw err;
};

export function incomeRouter(db: Db) {
  const r = Router();

  // One income, with where its money went (for the entry screen).
  r.get("/:id", async (req, res) => {
    const [row] = await db
      .select({ income: incomeEntries, currency: wallets.currency })
      .from(incomeEntries)
      .innerJoin(wallets, eq(wallets.id, incomeEntries.walletId))
      .where(and(eq(incomeEntries.id, req.params.id), eq(incomeEntries.userId, req.user!.id)))
      .catch(badUuidAs404("Income"));
    if (!row) throw notFound("Income");
    const { userId: _userId, allocation, ...income } = row.income;
    const ids = [...new Set([...(allocation?.goals ?? []), ...(allocation?.repayments ?? [])].map((g) => g.goalId))];
    const names = ids.length ? await db.select({ id: goals.id, name: goals.name }).from(goals).where(eq(goals.userId, req.user!.id)) : [];
    const nameOf = (id: string) => names.find((n) => n.id === id)?.name ?? "Goal";
    res.json({
      ...income,
      currency: row.currency,
      allocation: allocation && {
        ...allocation,
        goals: allocation.goals.map((g) => ({ ...g, goalName: nameOf(g.goalId) })),
        repayments: allocation.repayments.map((rp) => ({ ...rp, goalName: nameOf(rp.goalId) })),
      },
    });
  });

  // Only the note: a wrong amount, date or wallet is fixed by undoing and logging it again.
  r.patch("/:id", async (req, res) => {
    const body = updateIncomeSchema.parse(req.body);
    const [updated] = await db
      .update(incomeEntries)
      .set({ note: body.note })
      .where(and(eq(incomeEntries.id, req.params.id), eq(incomeEntries.userId, req.user!.id)))
      .returning({ id: incomeEntries.id, note: incomeEntries.note })
      .catch(badUuidAs404("Income"));
    if (!updated) throw notFound("Income");
    res.json(updated);
  });

  // "Undo": reverses the income's split exactly, when nothing has built on it since (409 otherwise).
  r.delete("/:id", async (req, res) => {
    res.json(await undoIncome(db, req.user!, req.params.id));
  });

  r.post("/", async (req, res) => {
    const body = createIncomeSchema.parse(req.body);
    res.status(201).json(await recordIncome(db, req.user!, body));
  });

  r.get("/", async (req, res) => {
    const { from, to, sourceType, limit } = incomeQuerySchema.parse(req.query);
    const query = db
      .select({
        id: incomeEntries.id,
        walletId: incomeEntries.walletId,
        currency: wallets.currency,
        amount: incomeEntries.amount,
        sourceType: incomeEntries.sourceType,
        receivedOn: incomeEntries.receivedOn,
        note: incomeEntries.note,
      })
      .from(incomeEntries)
      .innerJoin(wallets, eq(wallets.id, incomeEntries.walletId))
      .where(
        and(
          eq(incomeEntries.userId, req.user!.id),
          from ? gte(incomeEntries.receivedOn, from) : undefined,
          to ? lte(incomeEntries.receivedOn, to) : undefined,
          sourceType ? eq(incomeEntries.sourceType, sourceType) : undefined,
        ),
      )
      .orderBy(desc(incomeEntries.receivedOn), desc(incomeEntries.createdAt));
    res.json(limit ? await query.limit(limit) : await query);
  });

  return r;
}

export function expensesRouter(db: Db) {
  const r = Router();

  r.get("/:id", async (req, res) => {
    const [row] = await db
      .select({
        id: expenseEntries.id,
        walletId: expenseEntries.walletId,
        currency: wallets.currency,
        amount: expenseEntries.amount,
        categoryId: expenseEntries.categoryId,
        categoryName: categories.name,
        spentOn: expenseEntries.spentOn,
        note: expenseEntries.note,
      })
      .from(expenseEntries)
      .innerJoin(wallets, eq(wallets.id, expenseEntries.walletId))
      .innerJoin(categories, eq(categories.id, expenseEntries.categoryId))
      .where(and(eq(expenseEntries.id, req.params.id), eq(expenseEntries.userId, req.user!.id)))
      .catch(badUuidAs404("Expense"));
    if (!row) throw notFound("Expense");
    res.json(row);
  });

  r.patch("/:id", async (req, res) => {
    res.json(await updateExpense(db, req.user!, req.params.id, updateExpenseSchema.parse(req.body)));
  });

  r.delete("/:id", async (req, res) => {
    res.json(await deleteExpense(db, req.user!, req.params.id));
  });

  r.post("/", async (req, res) => {
    const body = createExpenseSchema.parse(req.body);
    const userId = req.user!.id;
    const result = await db.transaction(async (tx) => {
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.id, body.walletId), eq(wallets.userId, userId)))
        .for("update");
      if (!wallet) throw notFound("Wallet");
      const [category] = await tx
        .select()
        .from(categories)
        .where(and(eq(categories.id, body.categoryId), eq(categories.userId, userId)));
      if (!category) throw notFound("Category");
      if (category.currency !== wallet.currency) {
        throw badRequest("currency_mismatch", `This category is in ${category.currency}, the wallet is ${wallet.currency}`);
      }
      // The balance is spendable money only (goal and emergency-fund money is set aside), so an
      // expense can't take it below zero. Decided 2026-11-30; the app suggests a withdrawal instead.
      if (money(body.amount).gt(wallet.balance)) {
        const spendable = toAmountString(max(ZERO, money(wallet.balance)));
        throw badRequest(
          "insufficient_funds",
          `Only ${spendable} ${wallet.currency} is spendable in your ${wallet.currency} wallet. ` +
            "To cover this, withdraw from a goal or the emergency fund first.",
        );
      }
      const [expense] = await tx
        .insert(expenseEntries)
        .values({ userId, ...body })
        .returning();
      const [updated] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} - ${body.amount}` })
        .where(eq(wallets.id, wallet.id))
        .returning();

      // Category limits are soft (decided 2026-11-30): never refused, but the response says how
      // the category stands for the expense's month, so the app can warn when it goes over.
      let budget = null;
      if (category.monthlyLimit) {
        const [{ spent }] = (await tx
          .select({ spent: sql<string>`coalesce(sum(${expenseEntries.amount}), 0)` })
          .from(expenseEntries)
          .where(
            and(
              eq(expenseEntries.categoryId, category.id),
              gte(expenseEntries.spentOn, monthStart(body.spentOn)),
              lt(expenseEntries.spentOn, nextMonthStart(body.spentOn)),
            ),
          )) as [{ spent: string }];
        budget = {
          categoryName: category.name,
          monthlyLimit: category.monthlyLimit,
          spent: toAmountString(money(spent)),
          overLimit: money(spent).gt(category.monthlyLimit),
        };
      }
      return { expense: expense!, walletBalance: updated!.balance, budget };
    });
    res.status(201).json(result);
  });

  r.get("/", async (req, res) => {
    const { from, to } = dateRangeSchema.parse(req.query);
    const rows = await db
      .select({
        id: expenseEntries.id,
        walletId: expenseEntries.walletId,
        currency: wallets.currency,
        amount: expenseEntries.amount,
        categoryId: expenseEntries.categoryId,
        categoryName: categories.name,
        spentOn: expenseEntries.spentOn,
        note: expenseEntries.note,
      })
      .from(expenseEntries)
      .innerJoin(wallets, eq(wallets.id, expenseEntries.walletId))
      .innerJoin(categories, eq(categories.id, expenseEntries.categoryId))
      .where(
        and(
          eq(expenseEntries.userId, req.user!.id),
          from ? gte(expenseEntries.spentOn, from) : undefined,
          to ? lte(expenseEntries.spentOn, to) : undefined,
        ),
      )
      .orderBy(desc(expenseEntries.spentOn), desc(expenseEntries.createdAt));
    res.json(rows);
  });

  return r;
}

export function categoriesRouter(db: Db) {
  const r = Router();

  r.get("/", async (req, res) => {
    res.json(await db.select().from(categories).where(eq(categories.userId, req.user!.id)).orderBy(categories.name));
  });

  r.post("/", async (req, res) => {
    const body = createCategorySchema.parse(req.body);
    const [category] = await db
      .insert(categories)
      .values({ userId: req.user!.id, ...body })
      .returning();
    res.status(201).json(category);
  });

  return r;
}
