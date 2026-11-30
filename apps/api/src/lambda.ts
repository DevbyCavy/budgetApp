// Entry point for the `api` Lambda behind API Gateway (HTTP API with a Cognito JWT authorizer).
import serverless from "serverless-http";
import { createApp, MAX_BODY_BYTES } from "./app";
import { createDb } from "./db/client";

const { db } = createDb();

/**
 * serverless-http builds a request that is already marked complete and puts the raw body on
 * `req.body` as a Buffer. Express 5's body parser sees a finished request and skips it, so the
 * body would reach the routes as raw bytes. Parse JSON here instead. Malformed JSON becomes an
 * empty body, which the route's Zod validation then rejects with a 400.
 */
export function parseJsonBody(req: {
  body?: unknown;
  bodyTooLarge?: boolean;
  headers: Record<string, string | string[] | undefined>;
}) {
  if (!Buffer.isBuffer(req.body)) return;
  if (req.body.length > MAX_BODY_BYTES) {
    // Don't even decode it; the app answers 413.
    req.body = undefined;
    req.bodyTooLarge = true;
    return;
  }
  const raw = req.body.toString("utf8");
  const type = String(req.headers["content-type"] ?? "");
  req.body = undefined;
  if (!raw || !type.includes("application/json")) return;
  try {
    req.body = JSON.parse(raw);
  } catch {
    // leave undefined
  }
}

export const handler = serverless(createApp({ db }), {
  request(req: Express.Request & { body?: unknown; headers: Record<string, string | undefined> }, event: Express.Request["lambdaEvent"]) {
    req.lambdaEvent = event;
    parseJsonBody(req);
  },
});
