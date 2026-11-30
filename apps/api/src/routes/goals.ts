import { Router } from "express";
import { and, asc, eq, gt, sql } from "drizzle-orm";
import { addToGoalSchema, createGoalSchema, createWithdrawalSchema, max, min, money, toAmountString, updateGoalSchema, ZERO } from "@budget/shared";
import type { Db } from "../db/client";
import { goalContributions, goals, goalWithdrawals, wallets } from "../db/schema";
import { todayIn } from "../allocation";
import { badRequest, dbError, notFound } from "../http/errors";
import { goalView, loadGoals } from "../services/goals";
import { enqueueMessages } from "../services/outbox";

export function goalsRouter(db: Db) {
  const r = Router();

  // "Add money": move spendable money into a goal by hand, e.g. money just converted from the
  // other currency (allocation otherwise only happens when income is logged). Same rules as an
  // income's share: open withdrawals from this goal are repaid first, and a goal never holds
  // more than its price.
  r.post("/:id/contributions", async (req, res) => {
    const body = addToGoalSchema.parse(req.body);
    const user = req.user!;
    const amount = money(body.amount);
    const result = await db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ currency: goals.currency })
        .from(goals)
        .where(and(eq(goals.id, req.params.id), eq(goals.userId, user.id)))
        .catch(rethrowBadUuid);
      if (!owner) throw notFound("Goal");
      // Lock the wallet first, the same order as income allocation, so the saved amount can't move.
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.userId, user.id), eq(wallets.currency, owner.currency)))
        .for("update");
      const [goal] = await loadGoals(tx, user.id, { goalId: req.params.id });
      const remaining = max(ZERO, money(goal!.price).minus(goal!.saved));
      if (remaining.lte(0)) throw badRequest("goal_complete", "This goal is already fully saved");
      if (amount.gt(remaining)) {
        throw badRequest("over_goal", `Only ${toAmountString(remaining)} ${goal!.currency} more is needed for this goal`);
      }
      if (!wallet || amount.gt(wallet.balance)) {
        const spendable = toAmountString(max(ZERO, money(wallet?.balance ?? 0)));
        throw badRequest("insufficient_funds", `Only ${spendable} ${owner.currency} is spendable in your ${owner.currency} wallet`);
      }

      // Repay this goal's open withdrawals, oldest first, then add the rest as a contribution.
      let left = amount;
      const open = await tx
        .select()
        .from(goalWithdrawals)
        .where(and(eq(goalWithdrawals.goalId, goal!.id), gt(goalWithdrawals.amount, goalWithdrawals.amountRepaid)))
        .orderBy(asc(goalWithdrawals.withdrawnOn), asc(goalWithdrawals.id));
      let repaid = ZERO;
      for (const w of open) {
        if (left.lte(0)) break;
        const pay = min(left, money(w.amount).minus(w.amountRepaid));
        const fully = pay.eq(money(w.amount).minus(w.amountRepaid));
        await tx
          .update(goalWithdrawals)
          .set({ amountRepaid: sql`${goalWithdrawals.amountRepaid} + ${toAmountString(pay)}`, repaidAt: fully ? new Date() : undefined })
          .where(eq(goalWithdrawals.id, w.id));
        left = left.minus(pay);
        repaid = repaid.plus(pay);
      }
      if (left.gt(0)) {
        await tx.insert(goalContributions).values({ goalId: goal!.id, incomeEntryId: null, amount: toAmountString(left) });
      }
      const [updatedWallet] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} - ${body.amount}` })
        .where(eq(wallets.id, wallet.id))
        .returning();

      let [after] = await loadGoals(tx, user.id, { goalId: goal!.id });
      const achieved = money(after!.saved).gte(after!.price) && after!.status !== "achieved";
      if (achieved) {
        await tx.update(goals).set({ status: "achieved" }).where(eq(goals.id, goal!.id));
        await enqueueMessages(tx, user, [{ template: "goal_achieved", payload: { goalName: after!.name } }]);
        after = { ...after!, status: "achieved" };
      }
      return {
        goal: goalView(after!, todayIn(user.timezone)),
        repaid: toAmountString(repaid),
        walletBalance: updatedWallet!.balance,
        achieved,
      };
    });
    res.status(201).json(result);
  });

  r.get("/", async (req, res) => {
    const today = todayIn(req.user!.timezone);
    res.json((await loadGoals(db, req.user!.id)).map((g) => goalView(g, today)));
  });

  r.post("/", async (req, res) => {
    const body = createGoalSchema.parse(req.body);
    const [goal] = await db
      .insert(goals)
      .values({ userId: req.user!.id, ...body, targetDate: body.targetDate ?? null })
      .returning();
    res.status(201).json(goalView({ ...goal!, saved: "0.00", recentContributions: [] }, todayIn(req.user!.timezone)));
  });

  r.patch("/:id", async (req, res) => {
    const body = updateGoalSchema.parse(req.body);
    const user = req.user!;
    const [goal] = await db
      .update(goals)
      .set(body)
      .where(and(eq(goals.id, req.params.id), eq(goals.userId, user.id)))
      .returning({ id: goals.id })
      .catch(rethrowBadUuid);
    if (!goal) throw notFound("Goal");
    const [updated] = await loadGoals(db, user.id, { goalId: goal.id });
    res.json(goalView(updated!, todayIn(user.timezone)));
  });

  // An emergency dip: money leaves the goal for the wallet, and future income repays it first.
  r.post("/:id/withdrawals", async (req, res) => {
    const body = createWithdrawalSchema.parse(req.body);
    const user = req.user!;
    const result = await db.transaction(async (tx) => {
      const [owner] = await tx
        .select({ currency: goals.currency })
        .from(goals)
        .where(and(eq(goals.id, req.params.id), eq(goals.userId, user.id)))
        .catch(rethrowBadUuid);
      if (!owner) throw notFound("Goal");
      // Lock the wallet first, the same order as income allocation, so the saved amount can't move.
      const [wallet] = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.userId, user.id), eq(wallets.currency, owner.currency)))
        .for("update");
      const [goal] = await loadGoals(tx, user.id, { goalId: req.params.id });
      if (money(body.amount).gt(goal!.saved)) {
        throw badRequest("insufficient_savings", `Only ${goal!.saved} ${goal!.currency} is saved in this goal`);
      }
      const [withdrawal] = await tx
        .insert(goalWithdrawals)
        .values({ goalId: goal!.id, ...body })
        .returning();
      if (goal!.status === "achieved") await tx.update(goals).set({ status: "active" }).where(eq(goals.id, goal!.id));
      const [updatedWallet] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} + ${body.amount}` })
        .where(eq(wallets.id, wallet!.id))
        .returning();
      const [after] = await loadGoals(tx, user.id, { goalId: goal!.id });
      return { withdrawal: withdrawal!, goal: goalView(after!, todayIn(user.timezone)), walletBalance: updatedWallet!.balance };
    });
    res.status(201).json(result);
  });

  return r;
}

/** A malformed id in the URL is a 404, not a database error. */
function rethrowBadUuid(err: unknown): never {
  if (dbError(err).code === "22P02") throw notFound("Goal");
  throw err;
}
