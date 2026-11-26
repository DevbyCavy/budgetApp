import { Router } from "express";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import { allocationRulesSchema, emergencyFundSchema, money, toAmountString } from "@budget/shared";
import type { Db } from "../db/client";
import {
  allocationRules,
  categories,
  emergencyFund,
  emergencyFundContributions,
  expenseEntries,
  incomeEntries,
  wallets,
} from "../db/schema";
import { monthStart, nextMonthStart, todayIn } from "../allocation";
import { goalView, loadGoals } from "../services/goals";

async function loadFunds(db: Db, userId: string) {
  const [targets, saved] = await Promise.all([
    db.select().from(emergencyFund).where(eq(emergencyFund.userId, userId)),
    db
      .select({ currency: emergencyFundContributions.currency, total: sql<string>`sum(${emergencyFundContributions.amount})` })
      .from(emergencyFundContributions)
      .where(eq(emergencyFundContributions.userId, userId))
      .groupBy(emergencyFundContributions.currency),
  ]);
  return targets.map((f) => {
    const s = money(saved.find((x) => x.currency === f.currency)?.total ?? 0);
    return {
      currency: f.currency,
      targetAmount: f.targetAmount,
      saved: toAmountString(s),
      progressPct: Math.min(100, s.div(f.targetAmount).times(100).floor().toNumber()),
    };
  });
}

export function emergencyFundRouter(db: Db) {
  const r = Router();

  r.get("/", async (req, res) => {
    res.json(await loadFunds(db, req.user!.id));
  });

  r.put("/", async (req, res) => {
    const body = emergencyFundSchema.parse(req.body);
    await db
      .insert(emergencyFund)
      .values({ userId: req.user!.id, ...body })
      .onConflictDoUpdate({ target: [emergencyFund.userId, emergencyFund.currency], set: { targetAmount: body.targetAmount } });
    res.json(await loadFunds(db, req.user!.id));
  });

  return r;
}

export function allocationRulesRouter(db: Db) {
  const r = Router();

  // essentialsAmount is a monthly amount in the user's base currency.
  r.get("/", async (req, res) => {
    const [rules] = await db.select().from(allocationRules).where(eq(allocationRules.userId, req.user!.id));
    res.json({
      essentialsAmount: rules?.essentialsAmount ?? "0.00",
      goalsSharePct: rules?.goalsSharePct ?? 100,
      currency: req.user!.baseCurrency,
    });
  });

  r.put("/", async (req, res) => {
    const body = allocationRulesSchema.parse(req.body);
    const [rules] = await db
      .insert(allocationRules)
      .values({ userId: req.user!.id, ...body })
      .onConflictDoUpdate({ target: allocationRules.userId, set: body })
      .returning();
    res.json({ essentialsAmount: rules!.essentialsAmount, goalsSharePct: rules!.goalsSharePct, currency: req.user!.baseCurrency });
  });

  return r;
}

export function dashboardRouter(db: Db) {
  const r = Router();

  r.get("/", async (req, res) => {
    const user = req.user!;
    const today = todayIn(user.timezone);
    const from = monthStart(today);
    const to = nextMonthStart(today);

    const [userWallets, funds, goalRows, incomeByCurrency, spendByCategory] = await Promise.all([
      db
        .select({ id: wallets.id, currency: wallets.currency, balance: wallets.balance })
        .from(wallets)
        .where(eq(wallets.userId, user.id)),
      loadFunds(db, user.id),
      loadGoals(db, user.id),
      db
        .select({
          currency: wallets.currency,
          total: sql<string>`sum(${incomeEntries.amount})`,
          essentialsReserved: sql<string>`sum(${incomeEntries.essentialsReserved})`,
        })
        .from(incomeEntries)
        .innerJoin(wallets, eq(wallets.id, incomeEntries.walletId))
        .where(and(eq(incomeEntries.userId, user.id), gte(incomeEntries.receivedOn, from), lt(incomeEntries.receivedOn, to)))
        .groupBy(wallets.currency),
      db
        .select({
          categoryId: categories.id,
          name: categories.name,
          currency: categories.currency,
          monthlyLimit: categories.monthlyLimit,
          spent: sql<string>`coalesce(sum(${expenseEntries.amount}), 0)`,
        })
        .from(categories)
        .leftJoin(
          expenseEntries,
          and(
            eq(expenseEntries.categoryId, categories.id),
            gte(expenseEntries.spentOn, from),
            lt(expenseEntries.spentOn, to),
          ),
        )
        .where(eq(categories.userId, user.id))
        .groupBy(categories.id),
    ]);

    const spentByCurrency = new Map<string, ReturnType<typeof money>>();
    for (const c of spendByCategory) {
      spentByCurrency.set(c.currency, (spentByCurrency.get(c.currency) ?? money(0)).plus(c.spent));
    }
    const currencies = [...new Set([...incomeByCurrency.map((i) => i.currency), ...spentByCurrency.keys()])];

    res.json({
      wallets: userWallets,
      emergencyFunds: funds,
      goals: goalRows.map((g) => goalView(g, today)),
      month: {
        from,
        to,
        totals: currencies.map((currency) => {
          const inc = incomeByCurrency.find((i) => i.currency === currency);
          return {
            currency,
            income: toAmountString(money(inc?.total ?? 0)),
            expenses: toAmountString(spentByCurrency.get(currency) ?? money(0)),
            essentialsReserved: toAmountString(money(inc?.essentialsReserved ?? 0)),
          };
        }),
        categories: spendByCategory.map((c) => ({ ...c, spent: toAmountString(money(c.spent)) })),
      },
    });
  });

  return r;
}
