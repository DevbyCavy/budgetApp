// Local development server. Uses dev auth: send `x-dev-user: <any id>` instead of a Cognito token.
import express from "express";
import { createApp } from "./app";
import { createDb } from "./db/client";

if (process.env.NODE_ENV === "production") throw new Error("server.ts is for local development only");

const port = Number(process.env.PORT ?? 3000);
const { db } = createDb();

const server = express();
// CORS for the Expo web preview (`expo start --web`, served from another localhost port), used
// to look at the UI in a browser. Only http://localhost origins, and only in this dev server:
// the phone doesn't need CORS, and the Lambda behind API Gateway never runs this file.
server.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && /^http:\/\/localhost:\d+$/.test(origin)) {
    res.setHeader("access-control-allow-origin", origin);
    res.setHeader("access-control-allow-headers", "content-type, authorization, x-dev-user");
    res.setHeader("access-control-allow-methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    res.setHeader("vary", "origin");
    if (req.method === "OPTIONS") {
      res.status(204).end();
      return;
    }
  }
  next();
});
server.use(createApp({ db, devAuth: true }));

server.listen(port, () => {
  console.log(`API listening on http://localhost:${port}/api/v1`);
});
