import { Router } from "express";
import { eq } from "drizzle-orm";
import { CURRENCIES, profileSchema } from "@budget/shared";
import type { Db } from "../db/client";
import { users, wallets } from "../db/schema";
import { HttpError } from "../http/errors";

/** Profile setup. Creating the profile also opens one wallet per supported currency. */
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
