// Response shapes from apps/api. Amounts are decimal strings ("12.34"), never numbers.
import type { Currency } from "@budget/shared";

export type { Currency };

export interface Wallet {
  id: string;
  currency: Currency;
  balance: string;
}

export interface Profile {
  id: string;
  name: string;
  baseCurrency: Currency;
  timezone: string;
  phoneE164: string | null;
  whatsappOptIn: boolean;
  wallets: Wallet[];
}

export type GoalStatus = "active" | "paused" | "achieved";

export interface Goal {
  id: string;
  name: string;
  price: string;
  currency: Currency;
  priorityWeight: number;
  targetDate: string | null;
  status: GoalStatus;
  saved: string;
  remaining: string;
  progressPct: number;
  estimatedDate: string | null;
}

export interface EmergencyFund {
  currency: Currency;
  targetAmount: string;
  saved: string;
  progressPct: number;
}

export interface Category {
  id: string;
  name: string;
  monthlyLimit: string | null;
  currency: Currency;
}

export interface AllocationRules {
  essentialsAmount: string;
  goalsSharePct: number;
  currency: Currency;
}

export interface IncomeResult {
  allocation: {
    currency: Currency;
    essentials: string;
    emergencyFund: string;
    repayments: { withdrawalId: string; goalId: string; goalName: string; amount: string; fullyRepaid: boolean }[];
    goals: { goalId: string; goalName: string; amount: string; boosted: boolean }[];
    free: string;
  };
  events: { emergencyFundFilled: boolean; goalsAchieved: string[] };
  walletBalance: string;
}

export interface IncomeEntry {
  id: string;
  currency: Currency;
  amount: string;
  sourceType: "salary" | "incentive" | "side_deal" | "other";
  receivedOn: string;
  note: string | null;
}

export interface ExpenseEntry {
  id: string;
  currency: Currency;
  amount: string;
  categoryName: string;
  spentOn: string;
  note: string | null;
}

/** GET /income/:id. `allocation` is null for incomes logged before undo existed. */
export interface IncomeDetail extends IncomeEntry {
  allocation: {
    essentials: string;
    emergencyFund: string;
    free: string;
    goals: { goalId: string; goalName: string; amount: string }[];
    repayments: { withdrawalId: string; goalId: string; goalName: string; amount: string }[];
  } | null;
}

/** GET /expenses/:id */
export interface ExpenseDetail extends ExpenseEntry {
  categoryId: string;
}

/** POST /expenses. `budget` is null when the category has no monthly limit. */
export interface ExpenseResult {
  walletBalance: string;
  budget: { categoryName: string; monthlyLimit: string; spent: string; overLimit: boolean } | null;
}

export interface Dashboard {
  wallets: Wallet[];
  emergencyFunds: EmergencyFund[];
  goals: Goal[];
  month: {
    from: string;
    to: string;
    totals: { currency: Currency; income: string; expenses: string; essentialsReserved: string }[];
    categories: { categoryId: string; name: string; currency: Currency; monthlyLimit: string | null; spent: string }[];
  };
}
