import { Signer } from "@aws-sdk/rds-signer";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

export const DEFAULT_DATABASE_URL = "postgres://postgres:postgres@localhost:5433/budget";

/**
 * Where to connect, from the environment.
 *
 * - Local (`pnpm dev`, tests): DATABASE_URL, or the Docker database on 5433.
 * - Lambda (set by infra/lib/api-stack.ts): DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_SSL, and
 *   DB_AUTH=iam. With IAM auth there is no password: each new connection gets a 15-minute token
 *   signed locally with the Lambda role's credentials (no network call, so it works without
 *   internet access inside the VPC).
 */
export function poolConfigFromEnv(env = process.env): pg.PoolConfig {
  // One connection per Lambda instance (see the architecture doc); a small pool locally.
  const max = env.AWS_LAMBDA_FUNCTION_NAME ? 1 : 10;
  if (!env.DB_HOST) return { connectionString: env.DATABASE_URL ?? DEFAULT_DATABASE_URL, max };

  const host = env.DB_HOST;
  const port = Number(env.DB_PORT ?? 5432);
  const user = env.DB_USER ?? "app_user";
  const config: pg.PoolConfig = {
    host,
    port,
    user,
    database: env.DB_NAME ?? "budget",
    ssl: env.DB_SSL === "true" ? { rejectUnauthorized: true } : false,
    max,
  };
  if (env.DB_AUTH === "iam") {
    const signer = new Signer({ hostname: host, port, username: user, region: env.AWS_REGION });
    config.password = () => signer.getAuthToken();
  } else {
    config.password = env.DB_PASSWORD;
  }
  return config;
}

export function createDb(config: pg.PoolConfig | string = poolConfigFromEnv()) {
  const pool = new pg.Pool(typeof config === "string" ? { connectionString: config, max: 10 } : config);
  return { db: drizzle(pool, { schema }), pool };
}
