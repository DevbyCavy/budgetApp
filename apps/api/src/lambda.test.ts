import { describe, expect, it } from "vitest";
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

  it("rejects requests without a token's sub claim", async () => {
    const ev = event(invalidProfile);
    ev.requestContext.authorizer.jwt.claims = {} as never;
    expect((await invoke(ev)).status).toBe(401);
  });
});
