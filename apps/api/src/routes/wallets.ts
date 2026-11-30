import { Router } from "express";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { convertAmount, convertSchema, max, money, toAmountString, ZERO } from "@budget/shared";
import { z } from "zod";
import type { Db } from "../db/client";
import { currencyConversions, wallets } from "../db/schema";
import { badRequest } from "../http/errors";

/** NUMERIC(14,2) holds up to 12 digits before the point. */
const MAX_AMOUNT = money("999999999999.99");

/**
 * Moving spendable money between the user's USD and ZiG wallets (decided 2026-11-30).
 *
 * The user types the rate they actually got, always as "1 USD = X ZiG". Only spendable money
 * moves (goal and fund money is set aside), so a conversion can't take a wallet below zero,
 * the same rule as expenses. The result is rounded down to the cent.
 */
export function walletsRouter(db: Db) {
  const r = Router();

  r.post("/convert", async (req, res) => {
    const body = convertSchema.parse(req.body);
    const userId = req.user!.id;
    const toAmount = convertAmount(money(body.amount), body.fromCurrency, body.toCurrency, money(body.zigPerUsd));
    if (toAmount.lte(0)) throw badRequest("amount_too_small", "That converts to less than one cent");
    if (toAmount.gt(MAX_AMOUNT)) throw badRequest("amount_too_large", "That converts to more than the app can hold");

    const result = await db.transaction(async (tx) => {
      // Lock both wallets in a fixed order (by currency), so two conversions in opposite
      // directions can't deadlock waiting for each other.
      const locked = await tx
        .select()
        .from(wallets)
        .where(and(eq(wallets.userId, userId), inArray(wallets.currency, [body.fromCurrency, body.toCurrency])))
        .orderBy(asc(wallets.currency))
        .for("update");
      const from = locked.find((w) => w.currency === body.fromCurrency);
      const to = locked.find((w) => w.currency === body.toCurrency);
      if (!from || !to) throw badRequest("wallet_missing", "Set up your profile first");
      if (money(body.amount).gt(from.balance)) {
        const spendable = toAmountString(max(ZERO, money(from.balance)));
        throw badRequest("insufficient_funds", `Only ${spendable} ${from.currency} is spendable in your ${from.currency} wallet`);
      }

      const [conversion] = await tx
        .insert(currencyConversions)
        .values({
          userId,
          fromCurrency: body.fromCurrency,
          toCurrency: body.toCurrency,
          fromAmount: body.amount,
          toAmount: toAmountString(toAmount),
          zigPerUsd: body.zigPerUsd,
          convertedOn: body.convertedOn,
        })
        .returning();
      const [fromAfter] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} - ${body.amount}` })
        .where(eq(wallets.id, from.id))
        .returning();
      const [toAfter] = await tx
        .update(wallets)
        .set({ balance: sql`${wallets.balance} + ${toAmountString(toAmount)}` })
        .where(eq(wallets.id, to.id))
        .returning();
      return {
        conversion: conversion!,
        wallets: [fromAfter!, toAfter!].map((w) => ({ id: w.id, currency: w.currency, balance: w.balance })),
      };
    });
    res.status(201).json(result);
  });

  // Newest first; `?limit=1` gives the rate to pre-fill.
  r.get("/conversions", async (req, res) => {
    const { limit } = z.object({ limit: z.coerce.number().int().min(1).max(500).optional() }).parse(req.query);
    const query = db
      .select()
      .from(currencyConversions)
      .where(eq(currencyConversions.userId, req.user!.id))
      .orderBy(desc(currencyConversions.createdAt));
    const rows = limit ? await query.limit(limit) : await query;
    res.json(rows.map(({ userId: _userId, ...c }) => c));
  });

  return r;
}
