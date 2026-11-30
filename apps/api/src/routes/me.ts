import { Router } from "express";
import { eq } from "drizzle-orm";
import { CURRENCIES, profileSchema } from "@budget/shared";
import type { Db } from "../db/client";
import { users, wallets } from "../db/schema";
import { HttpError } from "../http/errors";
import { deleteUserData, exportUserData } from "../services/account";

/**
 * Profile setup, data export and account deletion. Creating the profile also opens one wallet
 * per supported currency.
 */
export function meRouter(db: Db) {
  const r = Router();

  r.get("/", async (req, res) => {
    const [user] = await db.select().from(users).where(eq(users.cognitoSub, req.sub!));
    if (!user) throw new HttpError(409, "profile_required", "Set up your profile with PUT /me first");
    res.json(await profileView(db, user));
  });

  r.put("/", async (req, res) => {
    const body = profileSchema.parse(req.body);
    const user = await db.transaction(async (tx) => {
      const [u] = await tx
        .insert(users)
        .values({ cognitoSub: req.sub!, ...body })
        .onConflictDoUpdate({ target: users.cognitoSub, set: body })
        .returning();
      await tx
        .insert(wallets)
        .values(CURRENCIES.map((currency) => ({ userId: u!.id, currency })))
        .onConflictDoNothing();
      return u!;
    });
    res.json(await profileView(db, user));
  });

  // Everything stored about the caller, as one JSON document ("Export my data").
  r.get("/export", async (req, res) => {
    const [user] = await db.select().from(users).where(eq(users.cognitoSub, req.sub!));
    if (!user) throw new HttpError(409, "profile_required", "Set up your profile with PUT /me first");
    res.setHeader("content-disposition", `attachment; filename="budget-export-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(await exportUserData(db, user));
  });

  // Deletes the caller's data. The sign-in account lives in Cognito; the app deletes that itself
  // right after (DeleteUser with the user's own token), so this API needs no Cognito permissions.
  // Idempotent: deleting again, or with no profile, is also 204.
  r.delete("/", async (req, res) => {
    await deleteUserData(db, req.sub!);
    res.status(204).end();
  });

  return r;
}

async function profileView(db: Db, user: typeof users.$inferSelect) {
  const userWallets = await db
    .select({ id: wallets.id, currency: wallets.currency, balance: wallets.balance })
    .from(wallets)
    .where(eq(wallets.userId, user.id));
  return {
    id: user.id,
    name: user.name,
    baseCurrency: user.baseCurrency,
    timezone: user.timezone,
    phoneE164: user.phoneE164,
    whatsappOptIn: user.whatsappOptInAt !== null,
    wallets: userWallets,
  };
}
