// Applies database migrations in the deployed environment.
//
// Runs on your PC (outside the VPC): reads the RDS master password from Secrets Manager, then
// invokes the `migrate` Lambda (inside the VPC) with it. See apps/api/src/migrate.ts for why.
import { InvokeCommand, LambdaClient } from "@aws-sdk/client-lambda";
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { readOutputs } from "./outputs";

const out = readOutputs();
const secret = await new SecretsManagerClient({}).send(new GetSecretValueCommand({ SecretId: out.dbSecretArn }));
const { username, password } = JSON.parse(secret.SecretString ?? "{}") as { username?: string; password?: string };
if (!username || !password) throw new Error("The database secret has no username/password");

console.log(`Invoking ${out.migrateFunctionName} (first run can take a minute while the container starts)...`);
const res = await new LambdaClient({}).send(
  new InvokeCommand({ FunctionName: out.migrateFunctionName, Payload: Buffer.from(JSON.stringify({ username, password })) }),
);
const body = res.Payload ? Buffer.from(res.Payload).toString("utf8") : "";
if (res.FunctionError) {
  console.error(`Migration failed (${res.FunctionError}):\n${body}`);
  process.exit(1);
}
console.log("Migration result:", body);
