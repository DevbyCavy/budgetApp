// Entry point for the `api` Lambda behind API Gateway (HTTP API with a Cognito JWT authorizer).
import serverless from "serverless-http";
import { createApp } from "./app";
import { createDb } from "./db/client";

const { db } = createDb();

export const handler = serverless(createApp({ db }), {
  request(req: Express.Request, event: Express.Request["lambdaEvent"]) {
    req.lambdaEvent = event;
  },
});
