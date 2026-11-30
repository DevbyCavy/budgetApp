import express from "express";
import type { Db } from "./db/client";
import { authenticate, requireUser } from "./http/auth";
import { errorHandler, HttpError } from "./http/errors";
import { meRouter } from "./routes/me";
import { goalsRouter } from "./routes/goals";
import { categoriesRouter, expensesRouter, incomeRouter } from "./routes/money";
import { allocationRulesRouter, dashboardRouter, emergencyFundRouter } from "./routes/settings";
import { activityRouter } from "./routes/activity";
import { walletsRouter } from "./routes/wallets";

/** Largest request body accepted, in bytes. The app never sends more than a few hundred. */
export const MAX_BODY_BYTES = 100 * 1024;

export interface AppOptions {
  db: Db;
  /** Trust the `x-dev-user` header instead of API Gateway's JWT claims. Local development only. */
  devAuth?: boolean;
}

export function createApp({ db, devAuth = false }: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: MAX_BODY_BYTES }));
  // In Lambda the body is parsed in lambda.ts instead (express.json never sees it), which flags
  // an oversized one here. API Gateway itself would allow up to 10 MB.
  app.use((req, _res, next) => next(req.bodyTooLarge ? new HttpError(413, "payload_too_large", "Request body is too large") : undefined));

  const api = express.Router();
  api.use(authenticate(devAuth));
  api.use("/me", meRouter(db));
  api.use(requireUser(db));
  api.use("/income", incomeRouter(db));
  api.use("/expenses", expensesRouter(db));
  api.use("/categories", categoriesRouter(db));
  api.use("/goals", goalsRouter(db));
  api.use("/emergency-fund", emergencyFundRouter(db));
  api.use("/allocation-rules", allocationRulesRouter(db));
  api.use("/dashboard", dashboardRouter(db));
  api.use("/wallets", walletsRouter(db));
  api.use("/activity", activityRouter(db));

  app.use("/api/v1", api);
  app.use((_req, res) => {
    res.status(404).json({ error: "not_found", message: "No such route" });
  });
  app.use(errorHandler);
  return app;
}
