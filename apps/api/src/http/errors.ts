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

export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  if (err instanceof HttpError) {
    res.status(err.status).json({ error: err.code, message: err.message });
  } else if (err instanceof ZodError) {
    res.status(400).json({ error: "validation_error", issues: err.issues });
  } else if (err?.type === "entity.parse.failed") {
    res.status(400).json({ error: "invalid_json", message: "Request body is not valid JSON" });
  } else {
    console.error(err);
    res.status(500).json({ error: "internal_error", message: "Something went wrong" });
  }
};
