import { RemovalPolicy } from "aws-cdk-lib";
import { Architecture } from "aws-cdk-lib/aws-lambda";

/**
 * Per-environment settings. This is the ONLY place where local (Floci) and real AWS differ;
 * the stacks themselves are identical, so what deploys to Floci today deploys to AWS later.
 *
 * Pick one with `cdk ... -c env=local|staging|prod` (defaults to local, see cdk.json).
 */
export type EnvName = "local" | "staging" | "prod";

export interface EnvConfig {
  name: EnvName;
  /** AWS account ID. Floci always reports 000000000000. */
  account: string;
  region: string;
  /**
   * Availability zones, listed explicitly so `cdk synth` doesn't have to call AWS to look them up.
   * An AZ is one physically separate data centre (or group of them) inside a region.
   */
  availabilityZones: string[];
  /**
   * Base URL of the Cognito token issuer, used by the API Gateway JWT authorizer.
   * Real AWS: undefined, so the standard https://cognito-idp.<region>.amazonaws.com is used.
   * Floci: its tokens are issued from its own address (see FLOCI_HOSTNAME in docker-compose.yml).
   */
  jwtIssuerBase?: string;
  /**
   * CPU type for Lambdas. ARM (Graviton) is ~20% cheaper on AWS; locally Floci runs the Lambda
   * as a Docker container on this x86 PC, where ARM would need slow emulation.
   */
  lambdaArchitecture: Architecture;
  /** Require TLS to Postgres. Real RDS supports it; Floci's RDS proxy doesn't. */
  dbSsl: boolean;
  /** What happens to the database and user pool when a stack is deleted. */
  removalPolicy: RemovalPolicy;
  deletionProtection: boolean;
  /** Run a standby database in a second AZ (doubles the RDS bill). */
  multiAz: boolean;
  /** Days of automated RDS backups to keep. */
  backupRetentionDays: number;
  /**
   * API Gateway throttle, in requests per second (steady rate, and short bursts above it).
   *
   * This is ONE limit shared by every user: HTTP APIs can't throttle per caller. So it's a
   * safety net for the database and the bill, set well above normal use, not a per-user limit.
   * Sizing: a screen load is about 3-5 calls, so 50/s covers a few hundred people using the app
   * at once. Each concurrently running Lambda holds one DB connection, and a db.t4g.micro allows
   * about 100, so the burst stays at 100. Per-user or per-IP limits come from AWS WAF in front of
   * the API on real AWS (see infra/README.md, "Before the first real AWS deploy").
   */
  apiThrottle: { ratePerSecond: number; burst: number };
  /** GitHub repo (owner/name) allowed to deploy here through OIDC; see lib/ci-stack.ts. */
  githubRepo?: string;
}

const GITHUB_REPO = "DevbyCavy/budgetApp";
const API_THROTTLE = { ratePerSecond: 50, burst: 100 };

const AZS_EU_WEST_1 = ["eu-west-1a", "eu-west-1b"];

const configs: Record<EnvName, EnvConfig> = {
  local: {
    name: "local",
    account: "000000000000",
    region: "eu-west-1",
    availabilityZones: AZS_EU_WEST_1,
    jwtIssuerBase: "http://172.30.0.10:4566",
    lambdaArchitecture: Architecture.X86_64,
    dbSsl: false,
    removalPolicy: RemovalPolicy.DESTROY,
    deletionProtection: false,
    multiAz: false,
    backupRetentionDays: 1,
    apiThrottle: API_THROTTLE,
  },
  // Region is still an open question in budget-app-architecture.md (eu-west-1 vs af-south-1).
  staging: {
    name: "staging",
    account: process.env.CDK_DEFAULT_ACCOUNT ?? "111111111111",
    region: "eu-west-1",
    availabilityZones: AZS_EU_WEST_1,
    lambdaArchitecture: Architecture.ARM_64,
    dbSsl: true,
    removalPolicy: RemovalPolicy.SNAPSHOT,
    deletionProtection: false,
    multiAz: false,
    backupRetentionDays: 7,
    apiThrottle: API_THROTTLE,
    githubRepo: GITHUB_REPO,
  },
  prod: {
    name: "prod",
    account: process.env.CDK_DEFAULT_ACCOUNT ?? "222222222222",
    region: "eu-west-1",
    availabilityZones: AZS_EU_WEST_1,
    lambdaArchitecture: Architecture.ARM_64,
    dbSsl: true,
    removalPolicy: RemovalPolicy.RETAIN,
    deletionProtection: true,
    multiAz: false,
    backupRetentionDays: 7,
    apiThrottle: API_THROTTLE,
    githubRepo: GITHUB_REPO,
  },
};

export function getConfig(name: unknown): EnvConfig {
  if (name !== "local" && name !== "staging" && name !== "prod") {
    throw new Error(`Unknown env "${String(name)}". Use -c env=local|staging|prod`);
  }
  return configs[name];
}

/**
 * SNAPSHOT (keep a final backup on delete) only exists for databases and disks. Everything else
 * gets RETAIN instead, so non-local data is never deleted together with its stack.
 */
export function removalPolicyWithoutSnapshot(config: EnvConfig): RemovalPolicy {
  return config.removalPolicy === RemovalPolicy.SNAPSHOT ? RemovalPolicy.RETAIN : config.removalPolicy;
}
