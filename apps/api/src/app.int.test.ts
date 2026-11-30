// Runs against the Docker database: `pnpm db:up && pnpm test:int`.
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import { eq, like } from "drizzle-orm";
import { createApp } from "./app";
import { createDb } from "./db/client";
import {
  categories,
  emergencyFundContributions,
  emergencyFundWithdrawals,
  currencyConversions,
  expenseEntries,
  goalContributions,
  goals,
  goalWithdrawals,
  incomeEntries,
  messageOutbox,
  users,
  wallets,
} from "./db/schema";

const { db, pool } = createDb();
const app = createApp({ db, devAuth: true });
const RUN = `test-${randomUUID()}`;

function as(sub: string) {
  const h = { "x-dev-user": `${RUN}-${sub}` };
  return {
    get: (url: string) => request(app).get(`/api/v1${url}`).set(h),
    put: (url: string, body: object) => request(app).put(`/api/v1${url}`).set(h).send(body),
    post: (url: string, body: object) => request(app).post(`/api/v1${url}`).set(h).send(body),
    patch: (url: string, body: object) => request(app).patch(`/api/v1${url}`).set(h).send(body),
    delete: (url: string) => request(app).delete(`/api/v1${url}`).set(h),
  };
}

afterAll(async () => {
  await db.delete(users).where(like(users.cognitoSub, `${RUN}-%`));
  await pool.end();
});

describe("auth and profile", () => {
  it("rejects requests without a user", async () => {
    const res = await request(app).get("/api/v1/dashboard");
    expect(res.status).toBe(401);
  });

  it("asks for a profile before anything else", async () => {
    const res = await as("noprofile").get("/goals");
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("profile_required");
  });

  it("validates the profile", async () => {
    const res = await as("bad").put("/me", { name: "", baseCurrency: "EUR", timezone: "Mars/Olympus" });
    expect(res.status).toBe(400);
    expect(res.body.issues.map((i: { path: string[] }) => i.path[0]).sort()).toEqual(["baseCurrency", "name", "timezone"]);
  });

  it("creates a profile with one wallet per currency, and updates it idempotently", async () => {
    const first = await as("profile").put("/me", { name: "Cavy", baseCurrency: "USD" });
    expect(first.status).toBe(200);
    expect(first.body.wallets.map((w: { currency: string }) => w.currency).sort()).toEqual(["USD", "ZiG"]);
    const second = await as("profile").put("/me", { name: "Calvin", baseCurrency: "USD" });
    expect(second.body.name).toBe("Calvin");
    expect(second.body.wallets).toHaveLength(2);
  });
});

describe("income allocation end to end", () => {
  const me = as("flow");
  let usd: string;
  let zig: string;
  let laptop: string;
  let phone: string;

  beforeAll(async () => {
    const profile = await me.put("/me", { name: "Flow", baseCurrency: "USD" });
    usd = profile.body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    zig = profile.body.wallets.find((w: { currency: string }) => w.currency === "ZiG").id;
    await me.put("/allocation-rules", { essentialsAmount: "300", goalsSharePct: 50 });
    await me.put("/emergency-fund", { currency: "USD", targetAmount: "500" });
    laptop = (await me.post("/goals", { name: "Laptop", price: "1000", currency: "USD", priorityWeight: 3 })).body.id;
    phone = (await me.post("/goals", { name: "Phone", price: "150", currency: "USD", priorityWeight: 1 })).body.id;
    await db.update(users).set({ whatsappOptInAt: new Date(), phoneE164: "+263771234567" }).where(eq(users.cognitoSub, `${RUN}-flow`));
  });

  it("first income: essentials, fills the emergency fund, splits half across goals", async () => {
    const res = await me.post("/income", { walletId: usd, amount: "1000", sourceType: "salary", receivedOn: "2026-10-05" });
    expect(res.status).toBe(201);
    const a = res.body.allocation;
    expect(a.essentials).toBe("300.00");
    expect(a.emergencyFund).toBe("500.00");
    expect(a.goals).toEqual([
      { goalId: laptop, goalName: "Laptop", amount: "75.00", boosted: false },
      { goalId: phone, goalName: "Phone", amount: "25.00", boosted: false },
    ]);
    expect(a.free).toBe("100.00");
    expect(res.body.walletBalance).toBe("400.00");
    expect(res.body.events.emergencyFundFilled).toBe(true);

    const fund = await me.get("/emergency-fund");
    expect(fund.body).toEqual([{ currency: "USD", targetAmount: "500.00", saved: "500.00", progressPct: 100 }]);
  });

  it("second income in the same month skips essentials already reserved", async () => {
    const res = await me.post("/income", { walletId: usd, amount: "400", sourceType: "side_deal", receivedOn: "2026-10-20" });
    const a = res.body.allocation;
    expect(a.essentials).toBe("0.00");
    expect(a.emergencyFund).toBe("0.00");
    expect(a.goals.map((g: { amount: string }) => g.amount)).toEqual(["150.00", "50.00"]);
    expect(a.free).toBe("200.00");
    expect(res.body.walletBalance).toBe("600.00");
  });

  it("income in the non-base currency skips essentials and has no USD goals to fund", async () => {
    const res = await me.post("/income", { walletId: zig, amount: "250", sourceType: "other", receivedOn: "2026-10-21" });
    expect(res.body.allocation).toMatchObject({ currency: "ZiG", essentials: "0.00", emergencyFund: "0.00", goals: [], free: "250.00" });
  });

  it("an emergency withdrawal moves money to the wallet and blocks overdrawing", async () => {
    const tooMuch = await me.post(`/goals/${phone}/withdrawals`, { amount: "500", reason: "Rent", withdrawnOn: "2026-10-22" });
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error).toBe("insufficient_savings");

    const res = await me.post(`/goals/${phone}/withdrawals`, { amount: "60", reason: "Doctor", withdrawnOn: "2026-10-22" });
    expect(res.status).toBe(201);
    expect(res.body.goal.saved).toBe("15.00");
    expect(res.body.walletBalance).toBe("660.00");
  });

  it("the next income repays the withdrawal before funding goals", async () => {
    const res = await me.post("/income", { walletId: usd, amount: "400", sourceType: "salary", receivedOn: "2026-11-01" });
    const a = res.body.allocation;
    expect(a.essentials).toBe("300.00"); // new month
    expect(a.repayments).toEqual([expect.objectContaining({ goalId: phone, amount: "60.00", fullyRepaid: true })]);
    // 40 left → 20 to goals: phone needs 75 more, gets its weighted 5; laptop 15.
    expect(a.goals.map((g: { amount: string }) => g.amount)).toEqual(["15.00", "5.00"]);

    const goals = await me.get("/goals");
    const p = goals.body.find((g: { id: string }) => g.id === phone);
    expect(p.saved).toBe("80.00");
  });

  it("marks a goal achieved when fully funded", async () => {
    const res = await me.post("/income", { walletId: usd, amount: "1000", sourceType: "incentive", receivedOn: "2026-11-02" });
    expect(res.body.events.goalsAchieved).toEqual([phone]);
    const goals = await me.get("/goals");
    expect(goals.body.find((g: { id: string }) => g.id === phone)).toMatchObject({ status: "achieved", saved: "150.00", progressPct: 100 });
  });

  it("queues WhatsApp messages for an opted-in user", async () => {
    const [user] = await db.select().from(users).where(eq(users.cognitoSub, `${RUN}-flow`));
    const rows = await db.select().from(messageOutbox).where(eq(messageOutbox.userId, user!.id));
    const templates = rows.map((r) => r.templateName);
    expect(templates).toContain("emergency_fund_full");
    expect(templates).toContain("goal_achieved");
    expect(rows.every((r) => r.status === "pending")).toBe(true);
  });

  it("updates a goal and rejects someone else's", async () => {
    const res = await me.patch(`/goals/${laptop}`, { priorityWeight: 5, targetDate: "2027-06-30" });
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ priorityWeight: 5, targetDate: "2027-06-30", estimatedDate: null });
    expect((await as("intruder-profile").put("/me", { name: "X", baseCurrency: "USD" })).status).toBe(200);
    expect((await as("intruder-profile").patch(`/goals/${laptop}`, { priorityWeight: 1 })).status).toBe(404);
    expect((await me.patch("/goals/not-a-uuid", { priorityWeight: 1 })).status).toBe(404);
  });

  it("won't let another user log income into this wallet", async () => {
    const res = await as("intruder-profile").post("/income", { walletId: usd, amount: "1", sourceType: "other", receivedOn: "2026-11-02" });
    expect(res.status).toBe(404);
  });

  it("logs expenses against a category in the same currency", async () => {
    const food = (await me.post("/categories", { name: "Food", monthlyLimit: "200", currency: "USD" })).body.id;
    const before = (await me.get("/me")).body.wallets.find((w: { id: string }) => w.id === usd).balance;

    const res = await me.post("/expenses", { walletId: usd, amount: "45.50", categoryId: food, spentOn: "2026-11-03" });
    expect(res.status).toBe(201);
    expect(Number(res.body.walletBalance)).toBeCloseTo(Number(before) - 45.5, 2);

    const mismatch = await me.post("/expenses", { walletId: zig, amount: "10", categoryId: food, spentOn: "2026-11-03" });
    expect(mismatch.status).toBe(400);
    expect(mismatch.body.error).toBe("currency_mismatch");

    const list = await me.get("/expenses?from=2026-11-01&to=2026-11-30");
    expect(list.body).toEqual([expect.objectContaining({ amount: "45.50", categoryName: "Food", currency: "USD" })]);
  });

  it("refuses an expense bigger than the spendable balance, and changes nothing", async () => {
    const food = (await me.get("/categories")).body.find((c: { name: string }) => c.name === "Food").id;
    const before = (await me.get("/me")).body.wallets.find((w: { id: string }) => w.id === usd).balance;
    const tooMuch = (Number(before) + 0.01).toFixed(2);

    const res = await me.post("/expenses", { walletId: usd, amount: tooMuch, categoryId: food, spentOn: "2026-11-04" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("insufficient_funds");
    expect(res.body.message).toContain(`Only ${before} USD is spendable`);

    const after = (await me.get("/me")).body.wallets.find((w: { id: string }) => w.id === usd).balance;
    expect(after).toBe(before);
    const november = await me.get("/expenses?from=2026-11-01&to=2026-11-30");
    expect(november.body).toHaveLength(1);
  });

  it("allows going over a category's monthly limit, but says so", async () => {
    const food = (await me.get("/categories")).body.find((c: { name: string }) => c.name === "Food").id;
    // Food's limit is 200.00 and 45.50 is already spent in November.
    const within = await me.post("/expenses", { walletId: usd, amount: "100", categoryId: food, spentOn: "2026-11-05" });
    expect(within.status).toBe(201);
    expect(within.body.budget).toEqual({ categoryName: "Food", monthlyLimit: "200.00", spent: "145.50", overLimit: false });

    const over = await me.post("/expenses", { walletId: usd, amount: "60", categoryId: food, spentOn: "2026-11-06" });
    expect(over.status).toBe(201);
    expect(over.body.budget).toMatchObject({ spent: "205.50", overLimit: true });

    // A different month starts again from zero.
    const december = await me.post("/expenses", { walletId: usd, amount: "10", categoryId: food, spentOn: "2026-12-01" });
    expect(december.body.budget).toMatchObject({ spent: "10.00", overLimit: false });
  });

  it("rejects an impossible date with a 400 instead of a database error", async () => {
    const res = await me.post("/income", { walletId: usd, amount: "10", sourceType: "salary", receivedOn: "2026-02-31" });
    expect(res.status).toBe(400);
    expect(res.body.issues[0].message).toBe("That date doesn't exist");
    expect((await me.get("/income?from=2026-13-01")).status).toBe(400);
  });

  it("finds the most recent salary for 'Log salary again'", async () => {
    const res = await me.get("/income?sourceType=salary&limit=1");
    expect(res.status).toBe(200);
    // Salaries were logged on 2026-10-05 (1000) and 2026-11-01 (400); side deals don't count.
    expect(res.body).toEqual([expect.objectContaining({ amount: "400.00", sourceType: "salary", receivedOn: "2026-11-01", currency: "USD" })]);
    expect((await me.get("/income?sourceType=bonus")).status).toBe(400);
    expect((await me.get("/income?limit=0")).status).toBe(400);
  });

  it("lists income with a date filter", async () => {
    const res = await me.get("/income?from=2026-10-01&to=2026-10-31");
    expect(res.body.map((i: { amount: string }) => i.amount)).toEqual(["250.00", "400.00", "1000.00"]);
    expect((await me.get("/income?from=yesterday")).status).toBe(400);
  });

  it("serves the dashboard", async () => {
    const res = await me.get("/dashboard");
    expect(res.status).toBe(200);
    expect(res.body.wallets).toHaveLength(2);
    expect(res.body.goals).toHaveLength(2);
    expect(res.body.emergencyFunds[0]).toMatchObject({ currency: "USD", saved: "500.00" });
    expect(res.body.month).toHaveProperty("totals");
  });
});

describe("adding money to a goal by hand", () => {
  const me = as("topper");
  let usd: string;
  let bike: string;
  let cap: string;
  const add = (goalId: string, amount: string) => me.post(`/goals/${goalId}/contributions`, { amount });
  const balance = async () => (await me.get("/me")).body.wallets.find((w: { id: string }) => w.id === usd).balance;

  beforeAll(async () => {
    usd = (await me.put("/me", { name: "Topper", baseCurrency: "USD" })).body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    // 0% to goals, so income stays spendable and only "Add money" funds goals here.
    await me.put("/allocation-rules", { essentialsAmount: "0", goalsSharePct: 0 });
    bike = (await me.post("/goals", { name: "Bike", price: "300", currency: "USD", priorityWeight: 1 })).body.id;
    cap = (await me.post("/goals", { name: "Cap", price: "20", currency: "USD", priorityWeight: 1 })).body.id;
    await me.post("/income", { walletId: usd, amount: "500", sourceType: "salary", receivedOn: "2026-11-01" });
  });

  it("moves spendable money into the goal", async () => {
    const res = await add(bike, "100");
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ repaid: "0.00", walletBalance: "400.00", achieved: false });
    expect(res.body.goal).toMatchObject({ saved: "100.00", remaining: "200.00" });
  });

  it("never overfills a goal", async () => {
    const res = await add(bike, "200.01");
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "over_goal", message: "Only 200.00 USD more is needed for this goal" });
  });

  it("repays the goal's open withdrawal first, then contributes the rest", async () => {
    await me.post(`/goals/${bike}/withdrawals`, { amount: "40", reason: "Taxi", withdrawnOn: "2026-11-02" });
    expect(await balance()).toBe("440.00");
    const res = await add(bike, "50");
    expect(res.body.repaid).toBe("40.00");
    expect(res.body.goal.saved).toBe("110.00"); // 100 - 40 withdrawn + 40 repaid + 10 new
    expect(res.body.walletBalance).toBe("390.00");
  });

  it("refuses more than is spendable", async () => {
    const food = (await me.post("/categories", { name: "Food", currency: "USD" })).body.id;
    await me.post("/expenses", { walletId: usd, amount: "300", categoryId: food, spentOn: "2026-11-03" });
    const res = await add(bike, "100"); // 190 still needed, but only 90 spendable
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "insufficient_funds", message: "Only 90.00 USD is spendable in your USD wallet" });
    expect(await balance()).toBe("90.00");
  });

  it("completes a goal, then refuses more", async () => {
    const res = await add(cap, "20");
    expect(res.body).toMatchObject({ achieved: true });
    expect(res.body.goal).toMatchObject({ status: "achieved", saved: "20.00" });
    expect((await add(cap, "1")).body.error).toBe("goal_complete");
  });

  it("can't touch someone else's goal or a malformed id", async () => {
    expect((await as("stranger").post(`/goals/${bike}/contributions`, { amount: "1" })).status).toBe(409); // no profile
    await as("stranger").put("/me", { name: "Stranger", baseCurrency: "USD" });
    expect((await as("stranger").post(`/goals/${bike}/contributions`, { amount: "1" })).status).toBe(404);
    expect((await add("not-a-uuid", "1")).status).toBe(404);
  });
});

describe("currency conversion", () => {
  const me = as("converter");
  const wallet = async (c: string) => (await me.get("/me")).body.wallets.find((w: { currency: string }) => w.currency === c).balance;
  const convert = (fromCurrency: string, toCurrency: string, amount: string, zigPerUsd = "26.5") =>
    me.post("/wallets/convert", { fromCurrency, toCurrency, amount, zigPerUsd, convertedOn: "2026-11-15" });

  beforeAll(async () => {
    const usd = (await me.put("/me", { name: "Converter", baseCurrency: "USD" })).body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    await me.post("/income", { walletId: usd, amount: "300", sourceType: "salary", receivedOn: "2026-11-01" });
  });

  it("converts USD to ZiG at the typed rate", async () => {
    const res = await convert("USD", "ZiG", "100");
    expect(res.status).toBe(201);
    expect(res.body.conversion).toMatchObject({ fromAmount: "100.00", toAmount: "2650.00", zigPerUsd: "26.50000000" });
    expect(await wallet("USD")).toBe("200.00");
    expect(await wallet("ZiG")).toBe("2650.00");
  });

  it("converts back at the same quoted rate, rounding down to the cent", async () => {
    const res = await convert("ZiG", "USD", "100");
    expect(res.body.conversion.toAmount).toBe("3.77"); // 100 / 26.5 = 3.7735...
    expect(await wallet("ZiG")).toBe("2550.00");
    expect(await wallet("USD")).toBe("203.77");
  });

  it("refuses more than is spendable, and amounts that convert to nothing", async () => {
    const tooMuch = await convert("USD", "ZiG", "203.78");
    expect(tooMuch.status).toBe(400);
    expect(tooMuch.body.error).toBe("insufficient_funds");
    const tiny = await convert("ZiG", "USD", "0.01");
    expect(tiny.body.error).toBe("amount_too_small");
    const same = await convert("USD", "USD", "1");
    expect(same.status).toBe(400);
    expect(await wallet("USD")).toBe("203.77");
  });

  it("returns the latest rate first, to pre-fill the next conversion", async () => {
    await convert("USD", "ZiG", "1", "27.25");
    const res = await me.get("/wallets/conversions?limit=1");
    expect(res.body).toEqual([expect.objectContaining({ zigPerUsd: "27.25000000", fromCurrency: "USD" })]);
    expect(res.body[0]).not.toHaveProperty("userId");
    expect((await me.get("/wallets/conversions")).body).toHaveLength(3);
  });
});

describe("activity history", () => {
  const me = as("historian");
  let laptop: string;

  beforeAll(async () => {
    const usd = (await me.put("/me", { name: "Historian", baseCurrency: "USD" })).body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    await me.put("/allocation-rules", { essentialsAmount: "0", goalsSharePct: 50 });
    await me.put("/emergency-fund", { currency: "USD", targetAmount: "100" });
    laptop = (await me.post("/goals", { name: "Laptop", price: "500", currency: "USD", priorityWeight: 1 })).body.id;
    const food = (await me.post("/categories", { name: "Food", currency: "USD" })).body.id;

    await me.post("/income", { walletId: usd, amount: "300", sourceType: "salary", receivedOn: "2026-11-01", note: "Nov" });
    await me.post("/expenses", { walletId: usd, amount: "20", categoryId: food, spentOn: "2026-11-02" });
    await me.post(`/goals/${laptop}/withdrawals`, { amount: "10", reason: "Taxi", withdrawnOn: "2026-11-03" });
    await me.post("/emergency-fund/withdrawals", { currency: "USD", amount: "5", reason: "Meds", withdrawnOn: "2026-11-04" });
    await me.post("/wallets/convert", { fromCurrency: "USD", toCurrency: "ZiG", amount: "10", zigPerUsd: "26.5", convertedOn: "2026-11-05" });
    // Made "now", so dated today in the user's timezone.
    await me.post(`/goals/${laptop}/contributions`, { amount: "15" }); // repays the 10, adds 5
    await me.post("/emergency-fund/contributions", { currency: "USD", amount: "5" });
  });

  it("lists everything that moved money, newest first", async () => {
    const res = await me.get("/activity?from=2026-11-01");
    expect(res.status).toBe(200);
    expect(res.body.map((i: { kind: string }) => i.kind)).toEqual([
      "fund_add",
      "goal_add",
      "conversion",
      "fund_withdrawal",
      "goal_withdrawal",
      "expense",
      "income",
    ]);
    const byKind = Object.fromEntries(res.body.map((i: { kind: string }) => [i.kind, i]));
    expect(byKind.income).toMatchObject({ amount: "300.00", currency: "USD", sourceType: "salary", note: "Nov", date: "2026-11-01" });
    expect(byKind.expense).toMatchObject({ amount: "20.00", categoryName: "Food" });
    expect(byKind.goal_withdrawal).toMatchObject({ amount: "10.00", goalId: laptop, goalName: "Laptop", reason: "Taxi" });
    expect(byKind.fund_withdrawal).toMatchObject({ amount: "5.00", reason: "Meds", currency: "USD" });
    expect(byKind.conversion).toMatchObject({ fromCurrency: "USD", fromAmount: "10.00", toCurrency: "ZiG", toAmount: "265.00", date: "2026-11-05" });
    // "Add money" of 15 shows as one move, even though 10 of it repaid the withdrawal.
    expect(byKind.goal_add).toMatchObject({ amount: "5.00", goalName: "Laptop" });
    expect(byKind.fund_add).toMatchObject({ amount: "5.00", currency: "USD" });
    expect(JSON.stringify(res.body)).not.toContain("userId");
  });

  it("doesn't list an income's own split separately", async () => {
    const res = await me.get("/activity?from=2026-11-01");
    expect(res.body.filter((i: { kind: string }) => i.kind === "goal_add" || i.kind === "fund_add")).toHaveLength(2);
  });

  it("filters by date, and shows nobody else's", async () => {
    const res = await me.get("/activity?from=2026-11-03&to=2026-11-04");
    expect(res.body.map((i: { kind: string }) => i.kind)).toEqual(["fund_withdrawal", "goal_withdrawal"]);
    await as("neighbour").put("/me", { name: "Neighbour", baseCurrency: "USD" });
    expect((await as("neighbour").get("/activity")).body).toEqual([]);
    expect((await me.get("/activity?from=nope")).status).toBe(400);
  });
});

describe("fixing mistakes: editing and deleting expenses, undoing income", () => {
  const me = as("fixer");
  let usd: string;
  let phone: string;
  let food: string;
  let incomeA: string;
  const balance = async () => (await me.get("/me")).body.wallets.find((w: { id: string }) => w.id === usd).balance;
  const phoneSaved = async () => (await me.get("/goals")).body.find((g: { id: string }) => g.id === phone).saved;
  const fundSaved = async () => (await me.get("/emergency-fund")).body.find((f: { currency: string }) => f.currency === "USD").saved;
  const income = (amount: string, receivedOn: string) =>
    me.post("/income", { walletId: usd, amount, sourceType: "salary", receivedOn }).then((r) => r.body.income.id as string);

  beforeAll(async () => {
    usd = (await me.put("/me", { name: "Fixer", baseCurrency: "USD" })).body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    await me.put("/allocation-rules", { essentialsAmount: "0", goalsSharePct: 50 });
    await me.put("/emergency-fund", { currency: "USD", targetAmount: "100" });
    phone = (await me.post("/goals", { name: "Phone", price: "400", currency: "USD", priorityWeight: 1 })).body.id;
    food = (await me.post("/categories", { name: "Food", currency: "USD" })).body.id;
    // 300: 100 fills the fund, half of the other 200 goes to Phone, 100 is free.
    incomeA = await income("300", "2026-11-01");
  });

  it("shows one income with where its money went", async () => {
    const res = await me.get(`/income/${incomeA}`);
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ amount: "300.00", currency: "USD", sourceType: "salary" });
    expect(res.body.allocation).toMatchObject({ emergencyFund: "100.00", free: "100.00", goals: [{ goalId: phone, goalName: "Phone", amount: "100.00" }] });
    expect(res.body).not.toHaveProperty("userId");
  });

  it("edits an expense, moving the wallet by the difference", async () => {
    const expense = (await me.post("/expenses", { walletId: usd, amount: "30", categoryId: food, spentOn: "2026-11-02" })).body.expense.id;
    expect(await balance()).toBe("70.00");

    const res = await me.patch(`/expenses/${expense}`, { amount: "50", note: "Groceries", spentOn: "2026-11-03" });
    expect(res.status).toBe(200);
    expect(res.body.walletBalance).toBe("50.00");
    expect((await me.get(`/expenses/${expense}`)).body).toMatchObject({ amount: "50.00", note: "Groceries", spentOn: "2026-11-03", categoryName: "Food" });

    const tooMuch = await me.patch(`/expenses/${expense}`, { amount: "200" });
    expect(tooMuch.body).toMatchObject({ error: "insufficient_funds", message: "At most 100.00 USD is available for this expense" });
    expect((await me.patch(`/expenses/${expense}`, {})).status).toBe(400);

    const deleted = await me.delete(`/expenses/${expense}`);
    expect(deleted.body.walletBalance).toBe("100.00");
    expect((await me.get(`/expenses/${expense}`)).status).toBe(404);
  });

  it("only undoes the most recent income in the wallet", async () => {
    const incomeB = await income("50", "2026-11-04"); // fund full: 25 to Phone, 25 free
    expect(await balance()).toBe("125.00");
    const res = await me.delete(`/income/${incomeA}`);
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ error: "cannot_undo", message: "Only your most recent USD income can be undone. Undo the newer ones first." });

    expect((await me.delete(`/income/${incomeB}`)).body.walletBalance).toBe("100.00");
    expect(await phoneSaved()).toBe("100.00");
  });

  it("won't undo once its money has been spent or withdrawn", async () => {
    const spent = (await me.post("/expenses", { walletId: usd, amount: "80", categoryId: food, spentOn: "2026-11-05" })).body.expense.id;
    expect((await me.delete(`/income/${incomeA}`)).body.message).toContain("Some of it has been spent");
    await me.delete(`/expenses/${spent}`);

    await me.post(`/goals/${phone}/withdrawals`, { amount: "50", reason: "Rent", withdrawnOn: "2026-11-06" });
    expect((await me.delete(`/income/${incomeA}`)).body.message).toBe('Money from this income has since been withdrawn from "Phone".');
    // Put it back (repaying the withdrawal), and it can be undone again.
    await me.post(`/goals/${phone}/contributions`, { amount: "50" });
  });

  it("undoes an income exactly, then it's gone", async () => {
    const res = await me.delete(`/income/${incomeA}`);
    expect(res.status).toBe(200);
    expect(res.body.walletBalance).toBe("0.00");
    expect(await fundSaved()).toBe("0.00");
    expect(await phoneSaved()).toBe("0.00");
    expect((await me.get(`/income/${incomeA}`)).status).toBe(404);
  });

  it("puts back the withdrawal repayments it made", async () => {
    await income("200", "2026-11-10"); // fund 100, Phone 50, free 50
    await me.post(`/goals/${phone}/withdrawals`, { amount: "20", reason: "Bus", withdrawnOn: "2026-11-11" });
    expect(await phoneSaved()).toBe("30.00");
    const incomeD = await income("60", "2026-11-12"); // repays the 20 first, then Phone 20, free 20
    expect(await phoneSaved()).toBe("70.00");

    await me.delete(`/income/${incomeD}`);
    expect(await phoneSaved()).toBe("30.00"); // the withdrawal is open again
    expect(await balance()).toBe("70.00");
  });

  it("can't undo incomes logged before the split was recorded, or someone else's", async () => {
    const old = await income("10", "2026-11-13");
    await db.update(incomeEntries).set({ allocation: null }).where(eq(incomeEntries.id, old));
    expect((await me.delete(`/income/${old}`)).body.message).toContain("before undo was available");

    await as("snoop").put("/me", { name: "Snoop", baseCurrency: "USD" });
    expect((await as("snoop").delete(`/income/${old}`)).status).toBe(404);
    expect((await me.delete("/income/not-a-uuid")).status).toBe(404);
  });

  it("edits only an income's note", async () => {
    const [latest] = (await me.get("/income?limit=1")).body;
    const res = await me.patch(`/income/${latest.id}`, { note: "Bonus" });
    expect(res.body).toEqual({ id: latest.id, note: "Bonus" });
    expect((await me.patch(`/income/${latest.id}`, { amount: "1" })).status).toBe(400);
  });
});

describe("adding money to the emergency fund by hand", () => {
  const me = as("saver");
  let usd: string;
  const add = (amount: string) => me.post("/emergency-fund/contributions", { currency: "USD", amount });

  beforeAll(async () => {
    usd = (await me.put("/me", { name: "Saver", baseCurrency: "USD" })).body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    await me.put("/allocation-rules", { essentialsAmount: "0", goalsSharePct: 0 });
    // No fund target yet, so all 300 stays spendable.
    await me.post("/income", { walletId: usd, amount: "300", sourceType: "salary", receivedOn: "2026-11-01" });
  });

  it("needs a target first", async () => {
    const res = await add("10");
    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ error: "no_fund", message: "Set a USD emergency fund target first" });
  });

  it("never goes past the target", async () => {
    await me.put("/emergency-fund", { currency: "USD", targetAmount: "100" });
    const res = await add("100.01");
    expect(res.body).toMatchObject({ error: "over_target", message: "Only 100.00 USD more fills your emergency fund" });
  });

  it("moves spendable money into the fund, and says when it's full", async () => {
    const first = await add("60");
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ walletBalance: "240.00", filled: false });
    expect(first.body.fund).toMatchObject({ saved: "60.00", progressPct: 60 });

    const last = await add("40");
    expect(last.body).toMatchObject({ walletBalance: "200.00", filled: true });
    expect(last.body.fund).toMatchObject({ saved: "100.00", progressPct: 100 });
    expect((await add("1")).body.error).toBe("fund_full");
  });

  it("refuses more than is spendable", async () => {
    await me.post("/emergency-fund/withdrawals", { currency: "USD", amount: "100", reason: "Rent", withdrawnOn: "2026-11-02" });
    const food = (await me.post("/categories", { name: "Food", currency: "USD" })).body.id;
    await me.post("/expenses", { walletId: usd, amount: "260", categoryId: food, spentOn: "2026-11-03" }); // 300 - 260 = 40 left
    const res = await add("50");
    expect(res.body).toMatchObject({ error: "insufficient_funds", message: "Only 40.00 USD is spendable in your USD wallet" });
  });
});

describe("emergency fund withdrawals", () => {
  const me = as("dipper");
  let usd: string;
  const fundUsd = async () => (await me.get("/emergency-fund")).body.find((f: { currency: string }) => f.currency === "USD");
  const balance = async () => (await me.get("/me")).body.wallets.find((w: { id: string }) => w.id === usd).balance;

  beforeAll(async () => {
    usd = (await me.put("/me", { name: "Dipper", baseCurrency: "USD" })).body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    await me.put("/emergency-fund", { currency: "USD", targetAmount: "200" });
    // No essentials or goals: 200 fills the fund, 300 is spendable.
    await me.post("/income", { walletId: usd, amount: "500", sourceType: "salary", receivedOn: "2026-11-01" });
  });

  it("can't take out more than is saved", async () => {
    const res = await me.post("/emergency-fund/withdrawals", { currency: "USD", amount: "200.01", reason: "Car", withdrawnOn: "2026-11-02" });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("insufficient_savings");
    expect(res.body.message).toBe("Only 200.00 USD is in your USD emergency fund");
    const zig = await me.post("/emergency-fund/withdrawals", { currency: "ZiG", amount: "1", reason: "Car", withdrawnOn: "2026-11-02" });
    expect(zig.status).toBe(400);
  });

  it("moves the money to the wallet and lowers the fund", async () => {
    const before = await balance();
    const res = await me.post("/emergency-fund/withdrawals", { currency: "USD", amount: "80", reason: "Doctor", withdrawnOn: "2026-11-02" });
    expect(res.status).toBe(201);
    expect(res.body.fund).toEqual({ currency: "USD", targetAmount: "200.00", saved: "120.00", progressPct: 60 });
    expect(Number(res.body.walletBalance)).toBeCloseTo(Number(before) + 80, 2);
    expect(await fundUsd()).toMatchObject({ saved: "120.00" });
  });

  it("refills the fund from the next income before anything else", async () => {
    const res = await me.post("/income", { walletId: usd, amount: "100", sourceType: "side_deal", receivedOn: "2026-11-10" });
    expect(res.body.allocation.emergencyFund).toBe("80.00");
    expect(res.body.allocation.free).toBe("20.00");
    expect(await fundUsd()).toMatchObject({ saved: "200.00", progressPct: 100 });
  });

  it("validates the request", async () => {
    const res = await me.post("/emergency-fund/withdrawals", { currency: "USD", amount: "10", reason: "  ", withdrawnOn: "2026-02-30" });
    expect(res.status).toBe(400);
    expect(res.body.issues.map((i: { path: string[] }) => i.path[0]).sort()).toEqual(["reason", "withdrawnOn"]);
  });
});

describe("data export and account deletion", () => {
  const me = as("leaver");
  const other = as("stayer");
  let usd: string;
  let goalId: string;

  beforeAll(async () => {
    // Touch every table, including the links that don't cascade on their own
    // (income → wallet, expense → category, goal contribution → income).
    const profile = await me.put("/me", { name: "Leaver", baseCurrency: "USD" });
    usd = profile.body.wallets.find((w: { currency: string }) => w.currency === "USD").id;
    await me.put("/allocation-rules", { essentialsAmount: "100", goalsSharePct: 50 });
    await me.put("/emergency-fund", { currency: "USD", targetAmount: "200" });
    goalId = (await me.post("/goals", { name: "Bike", price: "300", currency: "USD", priorityWeight: 2 })).body.id;
    await me.post("/income", { walletId: usd, amount: "800", sourceType: "salary", receivedOn: "2026-11-02", note: "November pay" });
    const food = (await me.post("/categories", { name: "Food", currency: "USD" })).body.id;
    await me.post("/expenses", { walletId: usd, amount: "20", categoryId: food, spentOn: "2026-11-03" });
    await me.post(`/goals/${goalId}/withdrawals`, { amount: "10", reason: "Bus fare", withdrawnOn: "2026-11-04" });
    await me.post("/emergency-fund/withdrawals", { currency: "USD", amount: "5", reason: "Pharmacy", withdrawnOn: "2026-11-05" });
    await me.post("/wallets/convert", { fromCurrency: "USD", toCurrency: "ZiG", amount: "2", zigPerUsd: "26.5", convertedOn: "2026-11-06" });
    await other.put("/me", { name: "Stayer", baseCurrency: "USD" });
  });

  it("needs a profile to export", async () => {
    expect((await as("nobody").get("/me/export")).status).toBe(409);
  });

  it("exports everything the user stored, as exact amount strings", async () => {
    const res = await me.get("/me/export");
    expect(res.status).toBe(200);
    expect(res.headers["content-disposition"]).toMatch(/attachment; filename="budget-export-\d{4}-\d{2}-\d{2}\.json"/);
    const x = res.body;
    expect(x.format).toBe("budget-app-export/1");
    expect(x.profile).toMatchObject({ name: "Leaver", baseCurrency: "USD", cognitoSub: `${RUN}-leaver` });
    expect(x.allocationRules).toEqual({ essentialsAmount: "100.00", goalsSharePct: 50 });
    expect(x.wallets.map((w: { currency: string }) => w.currency)).toEqual(["USD", "ZiG"]);
    expect(x.income).toEqual([expect.objectContaining({ amount: "800.00", note: "November pay", essentialsReserved: "100.00" })]);
    expect(x.expenses).toEqual([expect.objectContaining({ amount: "20.00", spentOn: "2026-11-03" })]);
    expect(x.categories).toEqual([expect.objectContaining({ name: "Food", monthlyLimit: null })]);
    expect(x.emergencyFund.targets).toEqual([{ currency: "USD", targetAmount: "200.00" }]);
    expect(x.emergencyFund.contributions).toEqual([expect.objectContaining({ amount: "200.00" })]);
    expect(x.emergencyFund.withdrawals).toEqual([expect.objectContaining({ amount: "5.00", reason: "Pharmacy" })]);
    expect(x.currencyConversions).toEqual([expect.objectContaining({ fromAmount: "2.00", toAmount: "53.00" })]);
    expect(x.goals).toHaveLength(1);
    expect(x.goals[0]).toMatchObject({ name: "Bike", price: "300.00" });
    expect(x.goals[0].contributions.length).toBeGreaterThan(0);
    expect(x.goals[0].withdrawals).toEqual([expect.objectContaining({ amount: "10.00", reason: "Bus fare" })]);
    // Rows are the user's own, so their user_id isn't repeated on each one.
    expect(JSON.stringify(x)).not.toContain('"userId"');
    expect(JSON.stringify(x)).not.toContain("Stayer");
  });

  it("deletes every row the user owns, and nobody else's", async () => {
    const [user] = await db.select().from(users).where(eq(users.cognitoSub, `${RUN}-leaver`));
    const res = await me.delete("/me");
    expect(res.status).toBe(204);

    expect((await me.get("/me")).status).toBe(409);
    const uid = user!.id;
    const left = await Promise.all([
      db.select().from(users).where(eq(users.id, uid)),
      db.select().from(wallets).where(eq(wallets.userId, uid)),
      db.select().from(incomeEntries).where(eq(incomeEntries.userId, uid)),
      db.select().from(expenseEntries).where(eq(expenseEntries.userId, uid)),
      db.select().from(categories).where(eq(categories.userId, uid)),
      db.select().from(emergencyFundContributions).where(eq(emergencyFundContributions.userId, uid)),
      db.select().from(goals).where(eq(goals.userId, uid)),
      db.select().from(goalContributions).where(eq(goalContributions.goalId, goalId)),
      db.select().from(goalWithdrawals).where(eq(goalWithdrawals.goalId, goalId)),
      db.select().from(messageOutbox).where(eq(messageOutbox.userId, uid)),
      db.select().from(emergencyFundWithdrawals).where(eq(emergencyFundWithdrawals.userId, uid)),
      db.select().from(currencyConversions).where(eq(currencyConversions.userId, uid)),
    ]);
    expect(left.map((rows) => rows.length)).toEqual([0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);

    expect((await other.get("/me")).body.name).toBe("Stayer");
  });

  it("is idempotent, and the same sign-in can start over", async () => {
    expect((await me.delete("/me")).status).toBe(204);
    const fresh = await me.put("/me", { name: "Back again", baseCurrency: "ZiG" });
    expect(fresh.status).toBe(200);
    expect((await me.get("/goals")).body).toEqual([]);
  });
});
