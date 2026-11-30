import { sql } from "drizzle-orm";
import {
  date,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  index,
  uuid,
} from "drizzle-orm/pg-core";

/** An income's split as stored on income_entries.allocation (amounts as 2-decimal strings). */
export interface StoredAllocation {
  essentials: string;
  emergencyFund: string;
  free: string;
  goals: { goalId: string; amount: string }[];
  repayments: { withdrawalId: string; goalId: string; amount: string }[];
}

// Money is NUMERIC(14,2); Drizzle returns it as a string, which we hand to decimal.js.
const amount = (name: string) => numeric(name, { precision: 14, scale: 2 });
const id = () => uuid("id").primaryKey().default(sql`gen_random_uuid()`);
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

export const currencyEnum = pgEnum("currency", ["USD", "ZiG"]);
export const sourceTypeEnum = pgEnum("income_source_type", ["salary", "incentive", "side_deal", "other"]);
export const goalStatusEnum = pgEnum("goal_status", ["active", "paused", "achieved"]);
export const outboxStatusEnum = pgEnum("outbox_status", ["pending", "claimed", "sent", "failed"]);

export const users = pgTable("users", {
  id: id(),
  cognitoSub: text("cognito_sub").notNull().unique(),
  name: text("name").notNull(),
  phoneE164: text("phone_e164"),
  baseCurrency: currencyEnum("base_currency").notNull(),
  whatsappOptInAt: timestamp("whatsapp_opt_in_at", { withTimezone: true }),
  timezone: text("timezone").notNull().default("Africa/Harare"),
  createdAt: createdAt(),
});

export const wallets = pgTable(
  "wallets",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    currency: currencyEnum("currency").notNull(),
    balance: amount("balance").notNull().default("0"),
  },
  (t) => [uniqueIndex("wallets_user_currency_uq").on(t.userId, t.currency)],
);

export const incomeEntries = pgTable(
  "income_entries",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    amount: amount("amount").notNull(),
    sourceType: sourceTypeEnum("source_type").notNull(),
    receivedOn: date("received_on").notNull(),
    note: text("note"),
    /** Essentials taken from this income; the monthly reserve is the sum over the month's incomes. */
    essentialsReserved: amount("essentials_reserved").notNull().default("0"),
    /**
     * Exactly how this income was split, so it can be undone precisely (repayments in particular
     * aren't traceable any other way). Null for incomes logged before undo existed.
     */
    allocation: jsonb("allocation").$type<StoredAllocation>(),
    createdAt: createdAt(),
  },
  (t) => [index("income_user_received_idx").on(t.userId, t.receivedOn)],
);

export const categories = pgTable("categories", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  monthlyLimit: amount("monthly_limit"),
  currency: currencyEnum("currency").notNull(),
});

export const expenseEntries = pgTable(
  "expense_entries",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    walletId: uuid("wallet_id").notNull().references(() => wallets.id),
    amount: amount("amount").notNull(),
    categoryId: uuid("category_id").notNull().references(() => categories.id),
    spentOn: date("spent_on").notNull(),
    note: text("note"),
    createdAt: createdAt(),
  },
  (t) => [index("expense_user_spent_idx").on(t.userId, t.spentOn)],
);

export const emergencyFund = pgTable(
  "emergency_fund",
  {
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    currency: currencyEnum("currency").notNull(),
    targetAmount: amount("target_amount").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.currency] })],
);

// Saved amount = contributions - withdrawals (services/fund.ts), derived like goals and never stored.
export const emergencyFundContributions = pgTable(
  "emergency_fund_contributions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    currency: currencyEnum("currency").notNull(),
    /** The income this came from, or null when the user added spendable money by hand ("Add money"). */
    incomeEntryId: uuid("income_entry_id").references(() => incomeEntries.id, { onDelete: "cascade" }),
    amount: amount("amount").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ef_contrib_user_currency_idx").on(t.userId, t.currency)],
);

// Money taken out of the emergency fund. Saved = contributions - withdrawals. No repayment rows
// are needed: the fund is topped up to its target before goals, so later income refills it first.
export const emergencyFundWithdrawals = pgTable(
  "emergency_fund_withdrawals",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    currency: currencyEnum("currency").notNull(),
    amount: amount("amount").notNull(),
    reason: text("reason").notNull(),
    withdrawnOn: date("withdrawn_on").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("ef_withdrawal_user_currency_idx").on(t.userId, t.currency)],
);

export const goals = pgTable("goals", {
  id: id(),
  userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  price: amount("price").notNull(),
  currency: currencyEnum("currency").notNull(),
  priorityWeight: integer("priority_weight").notNull(),
  targetDate: date("target_date"),
  status: goalStatusEnum("status").notNull().default("active"),
  createdAt: createdAt(),
});

export const goalContributions = pgTable("goal_contributions", {
  id: id(),
  goalId: uuid("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  /** The income this came from, or null when the user added spendable money by hand ("Add money"). */
  incomeEntryId: uuid("income_entry_id").references(() => incomeEntries.id),
  amount: amount("amount").notNull(),
  createdAt: createdAt(),
});

export const goalWithdrawals = pgTable("goal_withdrawals", {
  id: id(),
  goalId: uuid("goal_id").notNull().references(() => goals.id, { onDelete: "cascade" }),
  amount: amount("amount").notNull(),
  reason: text("reason").notNull(),
  withdrawnOn: date("withdrawn_on").notNull(),
  amountRepaid: amount("amount_repaid").notNull().default("0"),
  repaidAt: timestamp("repaid_at", { withTimezone: true }),
});

export const allocationRules = pgTable("allocation_rules", {
  userId: uuid("user_id").primaryKey().references(() => users.id, { onDelete: "cascade" }),
  essentialsAmount: amount("essentials_amount").notNull().default("0"),
  goalsSharePct: integer("goals_share_pct").notNull().default(100),
});

export const exchangeRates = pgTable("exchange_rates", {
  id: id(),
  base: currencyEnum("base").notNull(),
  quote: currencyEnum("quote").notNull(),
  rate: numeric("rate", { precision: 18, scale: 8 }).notNull(),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
});

// Money moved between a user's wallets at a rate they typed in (decided 2026-11-30: ZiG's
// official and street rates differ, and only the user knows what they got). The rate is always
// "1 USD = zig_per_usd ZiG", whichever way the money went. The latest one pre-fills the next.
export const currencyConversions = pgTable(
  "currency_conversions",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    fromCurrency: currencyEnum("from_currency").notNull(),
    toCurrency: currencyEnum("to_currency").notNull(),
    fromAmount: amount("from_amount").notNull(),
    toAmount: amount("to_amount").notNull(),
    zigPerUsd: numeric("zig_per_usd", { precision: 18, scale: 8 }).notNull(),
    convertedOn: date("converted_on").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("conversion_user_created_idx").on(t.userId, t.createdAt)],
);

export const messageOutbox = pgTable(
  "message_outbox",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    templateName: text("template_name").notNull(),
    payload: jsonb("payload").notNull(),
    status: outboxStatusEnum("status").notNull().default("pending"),
    attempts: integer("attempts").notNull().default(0),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("outbox_due_idx").on(t.status, t.availableAt)],
);

export const notificationLog = pgTable(
  "notification_log",
  {
    id: id(),
    userId: uuid("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
    templateName: text("template_name").notNull(),
    payload: jsonb("payload").notNull(),
    metaMessageId: text("meta_message_id").unique(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    status: text("status").notNull(),
  },
  (t) => [index("notification_user_sent_idx").on(t.userId, t.sentAt)],
);
