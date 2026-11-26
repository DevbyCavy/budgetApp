import { Router } from "express";
import { and, eq, sql } from "drizzle-orm";
import { createGoalSchema, createWithdrawalSchema, money, updateGoalSchema } from "@budget/shared";
import type { Db } from "../db/client";
import { goals, goalWithdrawals, wallets } from "../db/schema";
import { todayIn } from "../allocation";
import { badRequest, notFound } from "../http/errors";
import { goalView, loadGoals } from "../services/goals";

export function goalsRouter(db: Db) {
  const r = Router();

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
  if ((err as { code?: string }).code === "22P02") throw notFound("Goal");
  throw err;
}
