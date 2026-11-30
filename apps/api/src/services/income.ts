import { and, eq, gte, inArray, lt, sql } from "drizzle-orm";
import { max, money, toAmountString, ZERO, type CreateIncome } from "@budget/shared";
import type { Db } from "../db/client";
import {
  allocationRules,
  emergencyFund,
  emergencyFundContributions,
  goalContributions,
  goals,
  goalWithdrawals,
  incomeEntries,
  wallets,
} from "../db/schema";
import { allocateIncome, monthStart, nextMonthStart, todayIn } from "../allocation";
import type { User } from "../http/auth";
import { notFound } from "../http/errors";
import { fundSavedByCurrency } from "./fund";
import { estimatedDateFor, loadGoals, loadOpenWithdrawals } from "./goals";
import { enqueueMessages, type OutgoingMessage } from "./outbox";

const DAY_MS = 86_400_000;

/**
 * Logs one income and allocates it, all in one transaction: essentials, emergency fund,
 * withdrawal repayments, goals, free money. Locking the wallet row serialises allocations
 * per user and currency, so concurrent incomes can't both read the same saved amounts.
 */
export async function recordIncome(db: Db, user: User, input: CreateIncome) {
  return db.transaction(async (tx) => {
    const [wallet] = await tx
      .select()
      .from(wallets)
      .where(and(eq(wallets.id, input.walletId), eq(wallets.userId, user.id)))
      .for("update");
    if (!wallet) throw notFound("Wallet");
    const currency = wallet.currency;
    const today = todayIn(user.timezone);

    const [rules] = await tx.select().from(allocationRules).where(eq(allocationRules.userId, user.id));
    const goalsSharePct = rules?.goalsSharePct ?? 100;

    // Essentials are a monthly reserve in the base currency, spread over that month's incomes.
    let essentialsDue = ZERO;
    if (rules && currency === user.baseCurrency) {
      const [{ reserved }] = (await tx
        .select({ reserved: sql<string>`coalesce(sum(${incomeEntries.essentialsReserved}), 0)` })
        .from(incomeEntries)
        .where(
          and(
            eq(incomeEntries.walletId, wallet.id),
            gte(incomeEntries.receivedOn, monthStart(input.receivedOn)),
            lt(incomeEntries.receivedOn, nextMonthStart(input.receivedOn)),
          ),
        )) as [{ reserved: string }];
      essentialsDue = max(ZERO, money(rules.essentialsAmount).minus(reserved));
    }

    const [fund] = await tx
      .select()
      .from(emergencyFund)
      .where(and(eq(emergencyFund.userId, user.id), eq(emergencyFund.currency, currency)));
    // Contributions minus withdrawals, so money taken out is refilled from this income first.
    const fundSaved = fund ? toAmountString((await fundSavedByCurrency(tx, user.id, currency)).get(currency) ?? ZERO) : "0";

    const goalRows = await loadGoals(tx, user.id, { currency });
    const withdrawals = await loadOpenWithdrawals(tx, user.id, currency);

    const result = allocateIncome({
      income: { amount: input.amount, currency },
      today,
      essentialsAmount: toAmountString(essentialsDue),
      goalsSharePct,
      emergencyFund: fund ? { target: fund.targetAmount, saved: fundSaved } : null,
      goals: goalRows.map((g) => ({
        id: g.id,
        currency: g.currency,
        price: g.price,
        priorityWeight: g.priorityWeight,
        targetDate: g.targetDate,
        status: g.status,
        saved: g.saved,
      })),
      withdrawals,
    });

    const [income] = await tx
      .insert(incomeEntries)
      .values({
        userId: user.id,
        walletId: wallet.id,
        amount: input.amount,
        sourceType: input.sourceType,
        receivedOn: input.receivedOn,
        note: input.note,
        essentialsReserved: result.essentials,
        // The exact split, so "Undo" can reverse it (services/entries.ts).
        allocation: {
          essentials: result.essentials,
          emergencyFund: result.emergencyFund,
          free: result.free,
          goals: result.goals.filter((g) => money(g.amount).gt(0)).map((g) => ({ goalId: g.goalId, amount: g.amount })),
          repayments: result.repayments.map((r) => ({ withdrawalId: r.withdrawalId, goalId: r.goalId, amount: r.amount })),
        },
      })
      .returning();

    if (money(result.emergencyFund).gt(0)) {
      await tx
        .insert(emergencyFundContributions)
        .values({ userId: user.id, currency, incomeEntryId: income!.id, amount: result.emergencyFund });
    }

    const funded = result.goals.filter((g) => money(g.amount).gt(0));
    if (funded.length > 0) {
      await tx
        .insert(goalContributions)
        .values(funded.map((g) => ({ goalId: g.goalId, incomeEntryId: income!.id, amount: g.amount })));
    }

    for (const r of result.repayments) {
      await tx
        .update(goalWithdrawals)
        .set({
          amountRepaid: sql`${goalWithdrawals.amountRepaid} + ${r.amount}`,
          repaidAt: r.fullyRepaid ? new Date() : undefined,
        })
        .where(eq(goalWithdrawals.id, r.withdrawalId));
    }

    if (result.events.goalsAchieved.length > 0) {
      await tx.update(goals).set({ status: "achieved" }).where(inArray(goals.id, result.events.goalsAchieved));
    }

    // Essentials and free money stay spendable in the wallet; the rest is set aside.
    const spendable = money(result.essentials).plus(result.free);
    const [updatedWallet] = await tx
      .update(wallets)
      .set({ balance: sql`${wallets.balance} + ${toAmountString(spendable)}` })
      .where(eq(wallets.id, wallet.id))
      .returning();

    const nameOf = new Map(goalRows.map((g) => [g.id, g.name]));
    const messages = buildMessages(result, goalRows, nameOf, today, currency);
    await enqueueMessages(tx, user, messages);

    return {
      income: income!,
      allocation: {
        currency,
        essentials: result.essentials,
        emergencyFund: result.emergencyFund,
        repayments: result.repayments.map((r) => ({ ...r, goalName: nameOf.get(r.goalId)! })),
        goals: result.goals.map((g) => ({ ...g, goalName: nameOf.get(g.goalId)! })),
        free: result.free,
      },
      events: result.events,
      walletBalance: updatedWallet!.balance,
    };
  });
}

function buildMessages(
  result: ReturnType<typeof allocateIncome>,
  goalsBefore: Awaited<ReturnType<typeof loadGoals>>,
  nameOf: Map<string, string>,
  today: string,
  currency: string,
): OutgoingMessage[] {
  const messages: OutgoingMessage[] = [];
  if (result.events.emergencyFundFilled) messages.push({ template: "emergency_fund_full", payload: { currency } });
  for (const id of result.events.goalsAchieved) {
    messages.push({ template: "goal_achieved", payload: { goalName: nameOf.get(id) } });
  }
  for (const o of result.overrides) {
    messages.push({ template: "deadline_boost", payload: { goalName: nameOf.get(o.goalId), amount: o.allocated, currency } });
  }

  // goal_date_moved: an undated goal whose estimate moved at least a week closer.
  const achieved = new Set(result.events.goalsAchieved);
  for (const g of result.goals) {
    const before = goalsBefore.find((x) => x.id === g.goalId)!;
    if (achieved.has(g.goalId) || money(g.amount).lte(0)) continue;
    const repaid = result.repayments.filter((r) => r.goalId === g.goalId).reduce((acc, r) => acc.plus(r.amount), ZERO);
    const after = {
      ...before,
      saved: toAmountString(money(before.saved).plus(repaid).plus(g.amount)),
      recentContributions: [...before.recentContributions, g.amount],
    };
    const from = estimatedDateFor(before, today);
    const to = estimatedDateFor(after, today);
    if (!from || !to) continue;
    const weeksCloser = Math.floor((Date.parse(from) - Date.parse(to)) / (7 * DAY_MS));
    if (weeksCloser >= 1) {
      messages.push({ template: "goal_date_moved", payload: { goalName: before.name, weeksCloser, estimatedDate: to } });
    }
  }
  return messages;
}
