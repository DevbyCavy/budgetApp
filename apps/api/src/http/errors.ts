import type { ErrorRequestHandler } from "express";
import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export const notFound = (what: string) => new HttpError(404, "not_found", `${what} not found`);
export const badRequest = (code: string, message: string) => new HttpError(400, code, message);

/**
 * What gets logged for an unexpected error: what failed and where, never the request's data.
 * Database errors put the offending values (amounts, notes, dates) in their message and detail,
 * and those would otherwise end up in CloudWatch. The stack trace's first line is the message,
 * so it's dropped too.
 */
export function safeErrorLog(err: unknown, req: { method: string; route?: { path?: string }; baseUrl?: string }) {
  const e = (err ?? {}) as { name?: string; code?: string; constraint?: string; table?: string; column?: string; stack?: string };
  return {
    route: `${req.method} ${req.baseUrl ?? ""}${req.route?.path ?? ""}`,
    name: e.name,
    code: e.code,
    constraint: e.constraint,
    table: e.table,
    column: e.column,
    stack: e.stack?.split("\n").slice(1, 8).join("\n"),
  };
}

export const errorHandler: ErrorRequestHandler = (err, req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message });
  } else if (err instanceof ZodError) {
    res.status(400).json({ error: "validation_error", issues: err.issues });
  } else if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: "invalid_json", message: "Request body is not valid JSON" });
  } else if (err?.type === "entity.too.large") {
    res.status(413).json({ error: "payload_too_large", message: "Request body is too large" });
  } else {
    console.error("Unhandled error", safeErrorLog(err, req));
    res.status(500).json({ error: "internal_error", message: "Something went wrong" });
  }
};
