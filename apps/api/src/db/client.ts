import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import pg from "pg";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type Executor = Db | Tx;

export const DEFAULT_DATABASE_URL = "postgres://postgres:postgres@localhost:5433/budget";

// One connection per Lambda instance (see the architecture doc); a small pool locally.
// TODO(infra): swap the URL for an IAM auth token signer when deploying to RDS.
export function createDb(url = process.env.DATABASE_URL ?? DEFAULT_DATABASE_URL) {
  const pool = new pg.Pool({ connectionString: url, max: process.env.AWS_LAMBDA_FUNCTION_NAME ? 1 : 10 });
  return { db: drizzle(pool, { schema }), pool };
}
