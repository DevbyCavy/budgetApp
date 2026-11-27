// Entry point for the `migrate` Lambda (infra/lib/api-stack.ts), run by `pnpm infra:migrate`.
//
// It applies the Drizzle migrations in ./drizzle, then makes sure the `app_user` role exists and
// can log in with IAM tokens (rds_iam) and read and write the app's tables.
//
// Why the master password arrives in the event: this Lambda lives in the isolated VPC, which has
// no route to Secrets Manager (that would need a NAT Gateway or a paid VPC endpoint). So the
// caller, outside the VPC, reads the secret and passes it in. It's used for one connection and
// never logged or stored.
import * as path from "node:path";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import pg from "pg";
import { poolConfigFromEnv } from "./db/client";

export interface MigrateEvent {
  username: string;
  password: string;
}

const APP_USER = "app_user";

export async function handler(event: MigrateEvent) {
  if (!event?.username || !event?.password) throw new Error("migrate needs { username, password } for the master user");

  const pool = new pg.Pool({ ...poolConfigFromEnv(), user: event.username, password: event.password, max: 1 });
  try {
    const migrationsFolder = path.join(process.env.LAMBDA_TASK_ROOT ?? process.cwd(), "drizzle");
    await migrate(drizzle(pool), { migrationsFolder });

    await pool.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = '${APP_USER}') THEN
          CREATE ROLE ${APP_USER} LOGIN;
        END IF;
      END $$;
      GRANT rds_iam TO ${APP_USER};
      GRANT USAGE ON SCHEMA public TO ${APP_USER};
      GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${APP_USER};
      GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${APP_USER};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${APP_USER};
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT ON SEQUENCES TO ${APP_USER};
    `);

    const { rows } = await pool.query<{ count: string }>(
      "SELECT count(*) FROM information_schema.tables WHERE table_schema = 'public'",
    );
    return { ok: true, tables: Number(rows[0]?.count ?? 0), appUser: APP_USER };
  } finally {
    await pool.end();
  }
}
