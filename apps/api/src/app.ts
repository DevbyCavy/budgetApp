import express from "express";
import type { Db } from "./db/client";
import { authenticate, requireUser } from "./http/auth";
import { errorHandler } from "./http/errors";
import { meRouter } from "./routes/me";
import { goalsRouter } from "./routes/goals";
import { categoriesRouter, expensesRouter, incomeRouter } from "./routes/money";
import { allocationRulesRouter, dashboardRouter, emergencyFundRouter } from "./routes/settings";

export interface AppOptions {
  db: Db;
  /** Trust the `x-dev-user` header instead of API Gateway's JWT claims. Local development only. */
  devAuth?: boolean;
}

export function createApp({ db, devAuth = false }: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "100kb" }));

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

  app.use("/api/v1", api);
  app.use((_req, res) => {
    res.status(404).json({ error: "not_found", message: "No such route" });
  });
  app.use(errorHandler);
  return app;
}
