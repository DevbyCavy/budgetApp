import { Router } from "express";
import { and, eq, gte, lt, sql } from "drizzle-orm";
import {
  addToFundSchema,
  allocationRulesSchema,
  emergencyFundSchema,
  emergencyFundWithdrawalSchema,
  max,
  money,
  toAmountString,
  ZERO,
} from "@budget/shared";
import type { Db, Executor } from "../db/client";
import {
  allocationRules,
  categories,
  emergencyFund,
  emergencyFundContributions,
  emergencyFundWithdrawals,
  expenseEntries,
  incomeEntries,
  wallets,
} from "../db/schema";
import { monthStart, nextMonthStart, todayIn } from "../allocation";
import { badRequest } from "../http/errors";
import { fundSavedByCurrency } from "../services/fund";
import { goalView, loadGoals } from "../services/goals";
import { enqueueMessages } from "../services/outbox";

async function loadFunds(db: Executor, userId: string) {
  const [targets, saved] = await Promise.all([
    db.select().from(emergencyFund).where(eq(emergencyFund.userId, userId)),
    fundSavedByCurrency(db, userId),
  ]);
  return targets.map((f) => {
    const s = saved.get(f.currency) ?? ZERO;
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

  // "Add money": move spendable money into the fund by hand, e.g. after converting currency. Same
  // rules as income's top-up: the fund needs a target, and never holds more than it.
  r.post("/contributions", async (req, res) => {
    const body = addToFundSchema.parse(req.body);
    const user = req.user!;
    const amount = money(body.amount);
    const result = await db.transaction(async (tx) => {
      // Lock the wallet first, the same order as income allocation, so the saved amount can't move.
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.userId, user.id), eq(wallets.currency, body.currency)))
        .for("update");
      const [fund] = await tx
        .select()
        .from(emergencyFund)
        .where(and(eq(emergencyFund.userId, user.id), eq(emergencyFund.currency, body.currency)));
      if (!fund) throw badRequest("no_fund", `Set a ${body.currency} emergency fund target first`);
      const saved = (await fundSavedByCurrency(tx, user.id, body.currency)).get(body.currency) ?? ZERO;
      const shortfall = max(ZERO, money(fund.targetAmount).minus(saved));
      if (shortfall.lte(0)) throw badRequest("fund_full", `Your ${body.currency} emergency fund is already full`);
      if (amount.gt(shortfall)) {
        throw badRequest("over_target", `Only ${toAmountString(shortfall)} ${body.currency} more fills your emergency fund`);
      }
      if (!wallet || amount.gt(wallet.balance)) {
        const spendable = toAmountString(max(ZERO, money(wallet?.balance ?? 0)));
        throw badRequest("insufficient_funds", `Only ${spendable} ${body.currency} is spendable in your ${body.currency} wallet`);
      }

      await tx.insert(emergencyFundContributions).values({ userId: user.id, currency: body.currency, incomeEntryId: null, amount: body.amount });
      const [updated] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} - ${body.amount}` })
        .where(eq(wallets.id, wallet.id))
        .returning();
      const filled = amount.eq(shortfall);
      if (filled) await enqueueMessages(tx, user, [{ template: "emergency_fund_full", payload: { currency: body.currency } }]);
      const after = (await loadFunds(tx, user.id)).find((f) => f.currency === body.currency) ?? null;
      return { fund: after, walletBalance: updated!.balance, filled };
    });
    res.status(201).json(result);
  });

  // Take money out of the fund for an emergency (decided 2026-11-30). It goes to the wallet as
  // spendable money; the fund refills from later income before goals get anything.
  r.post("/withdrawals", async (req, res) => {
    const body = emergencyFundWithdrawalSchema.parse(req.body);
    const user = req.user!;
    const result = await db.transaction(async (tx) => {
      // Lock the wallet first, the same order as income allocation, so the saved amount can't move.
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.userId, user.id), eq(wallets.currency, body.currency)))
        .for("update");
      const saved = (await fundSavedByCurrency(tx, user.id, body.currency)).get(body.currency) ?? ZERO;
      if (!wallet || money(body.amount).gt(saved)) {
        throw badRequest(
          "insufficient_savings",
          `Only ${toAmountString(saved)} ${body.currency} is in your ${body.currency} emergency fund`,
        );
      }
      const [withdrawal] = await tx
        .insert(emergencyFundWithdrawals)
        .values({ userId: user.id, ...body })
        .returning();
      const [updated] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} + ${body.amount}` })
        .where(eq(wallets.id, wallet.id))
        .returning();
      const fund = (await loadFunds(tx, user.id)).find((f) => f.currency === body.currency) ?? null;
      return { withdrawal: withdrawal!, fund, walletBalance: updated!.balance };
    });
    res.status(201).json(result);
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
