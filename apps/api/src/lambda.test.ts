import { describe, expect, it } from "vitest";
import { safeErrorLog } from "./http/errors";
import { handler } from "./lambda";

// Runs the real Lambda handler with an API Gateway HTTP API (payload v2) event. No database is
// needed: PUT /me validates the body before touching the DB, so a validation error tells us
// whether the JSON body reached the route.
function event(body: string | undefined, opts: { base64?: boolean; contentType?: string } = {}) {
  return {
    version: "2.0",
    routeKey: "ANY /api/v1/{proxy+}",
    rawPath: "/api/v1/me",
    rawQueryString: "",
    headers: { "content-type": opts.contentType ?? "application/json" },
    requestContext: {
      http: { method: "PUT", path: "/api/v1/me", sourceIp: "1.2.3.4", protocol: "HTTP/1.1" },
      authorizer: { jwt: { claims: { sub: "lambda-test" }, scopes: [] } },
      stage: "$default",
    },
    body: opts.base64 && body ? Buffer.from(body).toString("base64") : body,
    isBase64Encoded: !!opts.base64,
  };
}

async function invoke(ev: ReturnType<typeof event>) {
  const res = (await handler(ev, {} as never)) as { statusCode: number; body: string };
  return { status: res.statusCode, json: JSON.parse(res.body) as { issues?: { path: string[]; code: string }[] } };
}

const invalidProfile = JSON.stringify({ name: "", baseCurrency: "EUR" });

describe("api Lambda handler", () => {
  it("passes the JSON body through to the route", async () => {
    const res = await invoke(event(invalidProfile));
    expect(res.status).toBe(400);
    // "too_small" means the route saw name: "". An unparsed body would give "invalid_type" (missing).
    expect(res.json.issues?.find((i) => i.path[0] === "name")?.code).toBe("too_small");
  });

  it("decodes base64 bodies", async () => {
    const res = await invoke(event(invalidProfile, { base64: true }));
    expect(res.json.issues?.find((i) => i.path[0] === "name")?.code).toBe("too_small");
  });

  it("treats malformed JSON as an empty body (400, not a crash)", async () => {
    const res = await invoke(event("{not json"));
    expect(res.status).toBe(400);
  });

  it("answers 413 to a body over 100 KB, without parsing it", async () => {
    const big = JSON.stringify({ name: "x".repeat(110 * 1024), baseCurrency: "USD" });
    const res = await invoke(event(big));
    expect(res.status).toBe(413);
    expect((res.json as { error?: string }).error).toBe("payload_too_large");
  });

  it("rejects requests without a token's sub claim", async () => {
    const ev = event(invalidProfile);
    ev.requestContext.authorizer.jwt.claims = {} as never;
    expect((await invoke(ev)).status).toBe(401);
  });
});

describe("safeErrorLog", () => {
  it("keeps what failed and where, but not the values in the message", () => {
    const err = Object.assign(new Error('invalid input syntax for type date: "2026-02-31" (note: rent for flat 4)'), {
      code: "22007",
      table: "income_entries",
    });
    const log = safeErrorLog(err, { method: "POST", baseUrl: "/api/v1/income", route: { path: "/" } });
    expect(log).toMatchObject({ route: "POST /api/v1/income/", name: "Error", code: "22007", table: "income_entries" });
    expect(JSON.stringify(log)).not.toContain("2026-02-31");
    expect(JSON.stringify(log)).not.toContain("rent for flat");
    expect(log.stack).toContain("at ");
  });

  it("unwraps Drizzle's query error and drops its multi-line message with the params", async () => {
    const { DrizzleQueryError } = await import("drizzle-orm/errors");
    const pgErr = Object.assign(new Error('invalid input syntax for type uuid: "abc"'), { code: "22P02", table: "goals" });
    const err = new DrizzleQueryError('select * from "goals" where "id" = $1', ["secret-note-value", "999.99"], pgErr);
    const log = safeErrorLog(err, { method: "PATCH", baseUrl: "/api/v1/goals", route: { path: "/:id" } });
    expect(log).toMatchObject({ code: "22P02", table: "goals" });
    const text = JSON.stringify(log);
    expect(text).not.toContain("secret-note-value");
    expect(text).not.toContain("999.99");
    expect(text).not.toContain("params");
    expect(log.stack?.split("\n").every((l) => l.trimStart().startsWith("at "))).toBe(true);
  });

  it("copes with non-Error values", () => {
    expect(safeErrorLog("boom", { method: "GET" })).toMatchObject({ route: "GET " });
    expect(safeErrorLog(undefined, { method: "GET" }).name).toBeUndefined();
  });
});
