// Runs a command (cdk, tsx …) pointed at Floci instead of real AWS.
// Every AWS SDK and the CDK CLI honour AWS_ENDPOINT_URL, so this is the whole switch.
// Usage: node scripts/with-floci.mjs <command> [args…]
import { spawnSync } from "node:child_process";

const [cmd, ...args] = process.argv.slice(2);
if (!cmd) {
  console.error("usage: node scripts/with-floci.mjs <command> [args...]");
  process.exit(2);
}
const env = {
  ...process.env,
  AWS_ENDPOINT_URL: "http://localhost:4566",
  AWS_REGION: "eu-west-1",
  AWS_DEFAULT_REGION: "eu-west-1",
  // Floci accepts any non-empty keys. These are not real credentials.
  AWS_ACCESS_KEY_ID: "test",
  AWS_SECRET_ACCESS_KEY: "test",
  BUDGET_ENV: "local",
};
delete env.AWS_PROFILE;
const result = spawnSync(cmd, args, { stdio: "inherit", env, shell: process.platform === "win32" });
process.exit(result.status ?? 1);
