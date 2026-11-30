import type { RequestHandler } from "express";
import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { users } from "../db/schema";
import { HttpError } from "./errors";

export type User = typeof users.$inferSelect;

declare global {
  namespace Express {
    interface Request {
      /** Cognito `sub` of the caller. */
      sub?: string;
      user?: User;
      /** Set by the Lambda handler when the raw body is over MAX_BODY_BYTES. */
      bodyTooLarge?: boolean;
      /** The raw API Gateway event, attached by the Lambda handler. */
      lambdaEvent?: { requestContext?: { authorizer?: { jwt?: { claims?: Record<string, unknown> } } } };
    }
  }
}

/**
 * API Gateway has already validated the Cognito JWT, so we only read its `sub` claim.
 * With `devAuth` (local only) the caller names themselves in the `x-dev-user` header instead.
 */
export function authenticate(devAuth: boolean): RequestHandler {
  return (req, _res, next) => {
    const sub = devAuth ? req.header("x-dev-user") : req.lambdaEvent?.requestContext?.authorizer?.jwt?.claims?.sub;
    if (typeof sub !== "string" || sub === "") return next(new HttpError(401, "unauthorized", "Not signed in"));
    req.sub = sub;
    next();
  };
}

/** Loads the caller's profile; every route except PUT/GET /me needs one. */
export function requireUser(db: Db): RequestHandler {
  return async (req, _res, next) => {
    const [user] = await db.select().from(users).where(eq(users.cognitoSub, req.sub!));
    if (!user) return next(new HttpError(409, "profile_required", "Set up your profile with PUT /me first"));
    req.user = user;
    next();
  };
}
