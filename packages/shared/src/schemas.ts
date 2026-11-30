import { z } from "zod";
import { CURRENCIES } from "./money";

// Shared between the app and the API. Amounts are positive decimal strings with
// up to 2 places and fit NUMERIC(14,2).
export const amountSchema = z
  .string()
  .regex(/^\d{1,12}(\.\d{1,2})?$/, "Amount must be a positive number with up to 2 decimals")
  .refine((v) => Number(v) > 0, "Amount must be greater than zero");

export const currencySchema = z.enum(CURRENCIES);
/** True for a real calendar date in YYYY-MM-DD (so not 2026-02-30 or 2026-13-01). */
export function isRealDate(value: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!m) return false;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d && y >= 1900 && y <= 2999;
}

// Checked here, not just by Postgres: an impossible date used to reach the database and fail as
// a 500 error (logging the request's values on the way).
export const isoDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")
  .refine(isRealDate, "That date doesn't exist");

export const sourceTypeSchema = z.enum(["salary", "incentive", "side_deal", "other"]);
export const goalStatusSchema = z.enum(["active", "paused", "achieved"]);

export const profileSchema = z.object({
  name: z.string().min(1).max(100),
  baseCurrency: currencySchema,
  timezone: z
    .string()
    .refine((tz) => {
      try {
        new Intl.DateTimeFormat("en-US", { timeZone: tz });
        return true;
      } catch {
        return false;
      }
    }, "Unknown timezone")
    .optional(),
  phoneE164: z.string().regex(/^\+[1-9]\d{6,14}$/, "Use international format, e.g. +263771234567").nullable().optional(),
});

export const dateRangeSchema = z.object({
  from: isoDateSchema.optional(),
  to: isoDateSchema.optional(),
});

/** An exchange rate as "1 USD = this many ZiG": positive, up to 8 decimals. */
export const zigPerUsdSchema = z
  .string()
  .regex(/^\d{1,9}(\.\d{1,8})?$/, "Rate must be a number like 26.5")
  .refine((v) => Number(v) > 0, "Rate must be greater than zero");

/** POST /wallets/convert: move spendable money between wallets at a rate the user typed in. */
export const convertSchema = z
  .object({
    fromCurrency: currencySchema,
    toCurrency: currencySchema,
    amount: amountSchema,
    zigPerUsd: zigPerUsdSchema,
    convertedOn: isoDateSchema,
  })
  .refine((c) => c.fromCurrency !== c.toCurrency, { message: "Pick two different currencies", path: ["toCurrency"] });

/** PATCH /expenses/:id: fix any of these; at least one. The wallet can't change (delete and re-add). */
export const updateExpenseSchema = z
  .object({
    amount: amountSchema,
    categoryId: z.string().uuid(),
    spentOn: isoDateSchema,
    note: z.string().max(500).nullable(),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change");

/** PATCH /income/:id: only the note. A wrong amount, date or wallet is fixed by undo + log again. */
export const updateIncomeSchema = z.object({ note: z.string().max(500).nullable() });

/** GET /income filters, e.g. `?sourceType=salary&limit=1` for the most recent salary. */
export const incomeQuerySchema = dateRangeSchema.extend({
  sourceType: sourceTypeSchema.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
});

export const createCategorySchema = z.object({
  name: z.string().min(1).max(100),
  monthlyLimit: amountSchema.nullable().optional(),
  currency: currencySchema,
});

export const createIncomeSchema = z.object({
  walletId: z.string().uuid(),
  amount: amountSchema,
  sourceType: sourceTypeSchema,
  receivedOn: isoDateSchema,
  note: z.string().max(500).optional(),
});

export const createExpenseSchema = z.object({
  walletId: z.string().uuid(),
  amount: amountSchema,
  categoryId: z.string().uuid(),
  spentOn: isoDateSchema,
  note: z.string().max(500).optional(),
});

export const createGoalSchema = z.object({
  name: z.string().min(1).max(100),
  price: amountSchema,
  currency: currencySchema,
  priorityWeight: z.number().int().min(1).max(100),
  targetDate: isoDateSchema.nullable().optional(),
});

export const updateGoalSchema = z
  .object({
    priorityWeight: z.number().int().min(1).max(100),
    targetDate: isoDateSchema.nullable(),
    status: goalStatusSchema,
  })
  .partial();

/** POST /goals/:id/contributions: move spendable money into a goal by hand. */
export const addToGoalSchema = z.object({
  amount: amountSchema,
});

export const createWithdrawalSchema = z.object({
  amount: amountSchema,
  reason: z.string().min(1).max(500),
  withdrawnOn: isoDateSchema,
});

export const emergencyFundSchema = z.object({
  currency: currencySchema,
  targetAmount: amountSchema,
});

/** POST /emergency-fund/contributions: move spendable money into the fund by hand. */
export const addToFundSchema = z.object({
  currency: currencySchema,
  amount: amountSchema,
});

export const emergencyFundWithdrawalSchema = z.object({
  currency: currencySchema,
  amount: amountSchema,
  reason: z.string().trim().min(1).max(500),
  withdrawnOn: isoDateSchema,
});

export const allocationRulesSchema = z.object({
  essentialsAmount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
  goalsSharePct: z.number().int().min(0).max(100),
});

export type Profile = z.infer<typeof profileSchema>;
export type CreateCategory = z.infer<typeof createCategorySchema>;
export type CreateIncome = z.infer<typeof createIncomeSchema>;
export type CreateExpense = z.infer<typeof createExpenseSchema>;
export type CreateGoal = z.infer<typeof createGoalSchema>;
export type UpdateGoal = z.infer<typeof updateGoalSchema>;
export type CreateWithdrawal = z.infer<typeof createWithdrawalSchema>;
export type AllocationRules = z.infer<typeof allocationRulesSchema>;
export type UpdateExpense = z.infer<typeof updateExpenseSchema>;
