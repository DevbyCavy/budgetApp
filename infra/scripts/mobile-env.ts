// Points the mobile app at a deployed environment: writes apps/mobile/.env.local from the stack
// outputs, so the app signs in with that environment's Cognito pool and calls its API.
// Restart `pnpm mobile` afterwards; Expo reads EXPO_PUBLIC_* variables at start.
//
// Undo with `pnpm infra:mobile-env --off` (back to dev sign-in against `pnpm dev`).
import { existsSync, rmSync, writeFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { readOutputs } from "./outputs";

const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../apps/mobile/.env.local");

if (process.argv.includes("--off")) {
  if (existsSync(file)) rmSync(file);
  console.log("Removed apps/mobile/.env.local. The app is back on dev sign-in against `pnpm dev`.");
  process.exit(0);
}

const envName = process.env.BUDGET_ENV ?? "local";
const out = readOutputs(envName);
const region = out.userPoolId.split("_")[0];
const apiId = new URL(out.apiUrl).hostname.split(".")[0];

const lines =
  envName === "local"
    ? [
        "# Floci on this PC. {host} becomes the PC's address as the phone sees it (from Expo).",
        "EXPO_PUBLIC_COGNITO_ENDPOINT=http://{host}:4566",
        // The phone can't use *.execute-api.localhost.floci.io (it resolves to the phone itself), so
        // use Floci's path-style URL. %24 is "$" (the $default stage), escaped so .env doesn't expand it.
        `EXPO_PUBLIC_API_URL=http://{host}:4566/restapis/${apiId}/%24default/_user_request_/api/v1`,
      ]
    : [`EXPO_PUBLIC_API_URL=${out.apiUrl}/api/v1`];

writeFileSync(
  file,
  [
    `# Written by \`pnpm infra:mobile-env\` for the ${envName} stack. Don't commit (it's git-ignored).`,
    "EXPO_PUBLIC_AUTH=cognito",
    `EXPO_PUBLIC_COGNITO_REGION=${region}`,
    `EXPO_PUBLIC_COGNITO_USER_POOL_ID=${out.userPoolId}`,
    `EXPO_PUBLIC_COGNITO_CLIENT_ID=${out.appClientId}`,
    ...lines,
    "",
  ].join("\n"),
);
console.log(`Wrote apps/mobile/.env.local for ${envName}. Restart \`pnpm mobile\` to pick it up.`);
if (envName === "local") {
  console.log("Sign-up codes and password-reset emails land in Floci's outbox: http://localhost:4566/_aws/ses");
}
