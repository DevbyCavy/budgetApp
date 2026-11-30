import { asc, eq, inArray } from "drizzle-orm";
import type { Db } from "../db/client";
import {
  allocationRules,
  categories,
  emergencyFund,
  emergencyFundContributions,
  emergencyFundWithdrawals,
  currencyConversions,
  expenseEntries,
  goalContributions,
  goals,
  goalWithdrawals,
  incomeEntries,
  messageOutbox,
  notificationLog,
  users,
  wallets,
} from "../db/schema";

/** Bump when the export's shape changes, so anyone reading old files can tell. */
export const EXPORT_FORMAT = "budget-app-export/1";

type User = typeof users.$inferSelect;

/** Drops the `userId` column: every row in an export belongs to the same user. */
const own = <T extends { userId: string }>(rows: T[]) => rows.map(({ userId: _userId, ...rest }) => rest);

/**
 * Everything the app stores about one user, for "Export my data". It's the data itself, not a
 * screen's view of it, so nothing is left out: every table with a user_id, plus goal
 * contributions and withdrawals (linked through the user's goals). The sign-in account itself
 * lives in Cognito and only appears here as `cognitoSub`.
 */
export async function exportUserData(db: Db, user: User) {
  const uid = user.id;
  const [
    userWallets,
    incomes,
    expenses,
    userCategories,
    funds,
    fundContributions,
    fundWithdrawals,
    conversions,
    userGoals,
    rules,
    outbox,
    notifications,
  ] = await Promise.all([
    db.select().from(wallets).where(eq(wallets.userId, uid)).orderBy(asc(wallets.currency)),
    db.select().from(incomeEntries).where(eq(incomeEntries.userId, uid)).orderBy(asc(incomeEntries.receivedOn), asc(incomeEntries.createdAt)),
    db.select().from(expenseEntries).where(eq(expenseEntries.userId, uid)).orderBy(asc(expenseEntries.spentOn), asc(expenseEntries.createdAt)),
    db.select().from(categories).where(eq(categories.userId, uid)).orderBy(asc(categories.name)),
    db.select().from(emergencyFund).where(eq(emergencyFund.userId, uid)),
    db.select().from(emergencyFundContributions).where(eq(emergencyFundContributions.userId, uid)).orderBy(asc(emergencyFundContributions.createdAt)),
    db.select().from(emergencyFundWithdrawals).where(eq(emergencyFundWithdrawals.userId, uid)).orderBy(asc(emergencyFundWithdrawals.withdrawnOn)),
    db.select().from(currencyConversions).where(eq(currencyConversions.userId, uid)).orderBy(asc(currencyConversions.createdAt)),
    db.select().from(goals).where(eq(goals.userId, uid)).orderBy(asc(goals.createdAt)),
    db.select().from(allocationRules).where(eq(allocationRules.userId, uid)),
    db.select().from(messageOutbox).where(eq(messageOutbox.userId, uid)).orderBy(asc(messageOutbox.createdAt)),
    db.select().from(notificationLog).where(eq(notificationLog.userId, uid)),
  ]);

  const goalIds = userGoals.map((g) => g.id);
  const [contributions, withdrawals] = goalIds.length
    ? await Promise.all([
        db.select().from(goalContributions).where(inArray(goalContributions.goalId, goalIds)).orderBy(asc(goalContributions.createdAt)),
        db.select().from(goalWithdrawals).where(inArray(goalWithdrawals.goalId, goalIds)).orderBy(asc(goalWithdrawals.withdrawnOn)),
      ])
    : [[], []];

  return {
    format: EXPORT_FORMAT,
    exportedAt: new Date().toISOString(),
    // Amounts are strings with 2 decimals, exactly as stored (never floats).
    profile: {
      id: user.id,
      cognitoSub: user.cognitoSub,
      name: user.name,
      baseCurrency: user.baseCurrency,
      timezone: user.timezone,
      phoneE164: user.phoneE164,
      whatsappOptInAt: user.whatsappOptInAt,
      createdAt: user.createdAt,
    },
    allocationRules: own(rules)[0] ?? null,
    wallets: own(userWallets),
    income: own(incomes),
    expenses: own(expenses),
    categories: own(userCategories),
    emergencyFund: { targets: own(funds), contributions: own(fundContributions), withdrawals: own(fundWithdrawals) },
    goals: own(userGoals).map((g) => ({
      ...g,
      contributions: contributions.filter((c) => c.goalId === g.id).map(({ goalId: _goalId, ...c }) => c),
      withdrawals: withdrawals.filter((w) => w.goalId === g.id).map(({ goalId: _goalId, ...w }) => w),
    })),
    currencyConversions: own(conversions),
    whatsapp: { queued: own(outbox), sent: own(notifications) },
  };
}

/**
 * Deletes the user and everything they own. Every table hangs off `users` with ON DELETE CASCADE
 * (goal contributions and withdrawals via goals), so one statement removes it all, atomically.
 * Returns false if there was no profile (already deleted, or never set up).
 */
export async function deleteUserData(db: Db, cognitoSub: string): Promise<boolean> {
  const deleted = await db.delete(users).where(eq(users.cognitoSub, cognitoSub)).returning({ id: users.id });
  return deleted.length > 0;
}
