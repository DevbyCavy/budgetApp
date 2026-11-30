import { and, eq, sql } from "drizzle-orm";
import { money, type Currency, type Money } from "@budget/shared";
import type { Executor } from "../db/client";
import { emergencyFundContributions, emergencyFundWithdrawals } from "../db/schema";

/**
 * What's in the user's emergency fund, per currency: everything contributed minus everything
 * withdrawn. Like a goal's saved amount it's derived on every read, never stored, so it can't
 * drift. Every reader (income allocation, GET /emergency-fund, withdrawals) goes through here.
 */
export async function fundSavedByCurrency(db: Executor, userId: string, currency?: Currency): Promise<Map<Currency, Money>> {
  const [contributed, withdrawn] = await Promise.all([
    db
      .select({ currency: emergencyFundContributions.currency, total: sql<string>`sum(${emergencyFundContributions.amount})` })
      .from(emergencyFundContributions)
      .where(
        and(
          eq(emergencyFundContributions.userId, userId),
          currency ? eq(emergencyFundContributions.currency, currency) : undefined,
        ),
      )
      .groupBy(emergencyFundContributions.currency),
    db
      .select({ currency: emergencyFundWithdrawals.currency, total: sql<string>`sum(${emergencyFundWithdrawals.amount})` })
      .from(emergencyFundWithdrawals)
      .where(
        and(eq(emergencyFundWithdrawals.userId, userId), currency ? eq(emergencyFundWithdrawals.currency, currency) : undefined),
      )
      .groupBy(emergencyFundWithdrawals.currency),
  ]);

  const saved = new Map<Currency, Money>();
  for (const c of contributed) saved.set(c.currency, money(c.total));
  for (const w of withdrawn) saved.set(w.currency, (saved.get(w.currency) ?? money(0)).minus(w.total));
  return saved;
}
