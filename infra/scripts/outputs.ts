import { readFileSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

/** Stack outputs written by `cdk deploy --outputs-file cdk-outputs.<env>.json`. */
export interface Outputs {
  apiUrl: string;
  migrateFunctionName: string;
  dbSecretArn: string;
  userPoolId: string;
  appClientId: string;
}

export function readOutputs(envName = process.env.BUDGET_ENV ?? "local"): Outputs {
  const file = path.resolve(path.dirname(fileURLToPath(import.meta.url)), `../cdk-outputs.${envName}.json`);
  let raw: Record<string, Record<string, string>>;
  try {
    raw = JSON.parse(readFileSync(file, "utf8"));
  } catch {
    throw new Error(`No ${path.basename(file)} yet. Run \`pnpm infra:deploy\` first.`);
  }
  const prefix = `Budget-${envName}`;
  const get = (stack: string, key: string) => {
    const value = raw[`${prefix}-${stack}`]?.[key];
    if (!value) throw new Error(`Output ${key} missing from stack ${prefix}-${stack} in ${path.basename(file)}`);
    return value;
  };
  return {
    apiUrl: get("Api", "ApiUrl"),
    migrateFunctionName: get("Api", "MigrateFunctionName"),
    dbSecretArn: get("Data", "DbSecretArn"),
    userPoolId: get("Auth", "UserPoolId"),
    appClientId: get("Auth", "AppClientId"),
  };
}
