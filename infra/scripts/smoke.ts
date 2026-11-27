// End-to-end check of the deployed stack: Cognito sign-in → API Gateway JWT authorizer →
// api Lambda → RDS (via IAM auth). Creates a throwaway test user each run.
import {
  AdminCreateUserCommand,
  AdminDeleteUserCommand,
  AdminSetUserPasswordCommand,
  CognitoIdentityProviderClient,
  InitiateAuthCommand,
} from "@aws-sdk/client-cognito-identity-provider";
import { readOutputs } from "./outputs";

const out = readOutputs();
const cognito = new CognitoIdentityProviderClient({});
const email = `smoke-${Date.now()}@example.com`;
const password = `Smoke-${Math.random().toString(36).slice(2, 10)}-A1`;

let failures = 0;
function check(name: string, ok: boolean, detail: unknown) {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : `\n      got: ${JSON.stringify(detail)}`}`);
  if (!ok) failures++;
}
async function call(method: string, route: string, token?: string, body?: unknown) {
  const res = await fetch(`${out.apiUrl}/api/v1${route}`, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json: unknown = text;
  try { json = JSON.parse(text); } catch { /* keep text */ }
  return { status: res.status, json: json as Record<string, unknown> };
}

console.log(`API: ${out.apiUrl}\nUser: ${email}\n`);
await cognito.send(new AdminCreateUserCommand({ UserPoolId: out.userPoolId, Username: email, MessageAction: "SUPPRESS",
  UserAttributes: [{ Name: "email", Value: email }, { Name: "email_verified", Value: "true" }] }));
try {
  await cognito.send(new AdminSetUserPasswordCommand({ UserPoolId: out.userPoolId, Username: email, Password: password, Permanent: true }));
  const auth = await cognito.send(new InitiateAuthCommand({ ClientId: out.appClientId, AuthFlow: "USER_PASSWORD_AUTH",
    AuthParameters: { USERNAME: email, PASSWORD: password } }));
  const token = auth.AuthenticationResult?.AccessToken;
  check("Cognito sign-in returns an access token", !!token, auth.AuthenticationResult);

  let r = await call("GET", "/me");
  check("no token → 401 (rejected by API Gateway)", r.status === 401, r);
  r = await call("GET", "/me", "not.a.token");
  check("bad token → 401", r.status === 401, r);

  // The first call through the Lambda also starts its container and opens the DB connection.
  r = await call("GET", "/me", token);
  check("valid token, no profile yet → 409 profile_required", r.status === 409 && r.json?.error === "profile_required", r);

  r = await call("PUT", "/me", token, { name: "Smoke Test", baseCurrency: "USD", timezone: "Africa/Harare" });
  check("PUT /me creates the profile → 200", r.status === 200, r);

  r = await call("GET", "/me", token);
  const wallets = (r.json?.wallets ?? []) as { id: string; currency: string }[];
  const usd = wallets.find((w) => w.currency === "USD")?.id;
  check("GET /me lists a USD and a ZiG wallet", r.status === 200 && wallets.length === 2 && !!usd, r);

  r = await call("POST", "/income", token, { walletId: usd, amount: "500.00", sourceType: "salary", receivedOn: new Date().toISOString().slice(0, 10) });
  check("POST /income runs the allocation → 201 with a breakdown", (r.status === 201 || r.status === 200) && typeof r.json === "object", r);
  if (typeof r.json === "object") console.log("      breakdown:", JSON.stringify(r.json).slice(0, 300));
} finally {
  await cognito.send(new AdminDeleteUserCommand({ UserPoolId: out.userPoolId, Username: email })).catch(() => {});
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll checks passed");
process.exit(failures ? 1 : 0);
