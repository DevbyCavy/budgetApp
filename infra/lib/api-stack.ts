import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as apigw from "aws-cdk-lib/aws-apigatewayv2";
import { HttpJwtAuthorizer } from "aws-cdk-lib/aws-apigatewayv2-authorizers";
import { HttpLambdaIntegration } from "aws-cdk-lib/aws-apigatewayv2-integrations";
import * as ec2 from "aws-cdk-lib/aws-ec2";
import * as lambda from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat, type NodejsFunctionProps } from "aws-cdk-lib/aws-lambda-nodejs";
import * as logs from "aws-cdk-lib/aws-logs";
import type * as rds from "aws-cdk-lib/aws-rds";
import type { Construct } from "constructs";
import { removalPolicyWithoutSnapshot, type EnvConfig } from "./config";
import { DB_APP_USER, DB_NAME } from "./data-stack";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

/**
 * API: the public front door and the code behind it.
 *
 * Request path: phone → API Gateway (HTTP API) → JWT authorizer → `api` Lambda → RDS.
 *
 * - API Gateway gives us an HTTPS URL, throttling, and checks the Cognito token on every
 *   request. Requests without a valid token are rejected before any Lambda runs (or is billed).
 * - The `api` Lambda runs the same Express app as `pnpm dev`, wrapped by serverless-http
 *   (apps/api/src/lambda.ts). It runs inside the VPC so it can reach the private database.
 * - Each Lambda has its own IAM role (least privilege). The api role may do exactly one database
 *   thing: `rds-db:connect` as `app_user`.
 * - The `migrate` Lambda applies schema migrations. It has no permissions at all beyond logging;
 *   the master password is handed to it per invocation by `pnpm infra:migrate`.
 */
export class ApiStack extends Stack {
  constructor(
    scope: Construct,
    id: string,
    props: StackProps & {
      config: EnvConfig;
      vpc: ec2.IVpc;
      lambdaSg: ec2.ISecurityGroup;
      db: rds.DatabaseInstance;
      issuerUrl: string;
      appClientId: string;
    },
  ) {
    super(scope, id, props);
    const { config, db } = props;

    const shared: NodejsFunctionProps = {
      runtime: lambda.Runtime.NODEJS_22_X,
      architecture: config.lambdaArchitecture,
      vpc: props.vpc,
      vpcSubnets: { subnetType: ec2.SubnetType.PRIVATE_ISOLATED },
      securityGroups: [props.lambdaSg],
      projectRoot: repoRoot,
      depsLockFilePath: path.join(repoRoot, "pnpm-lock.yaml"),
      bundling: {
        format: OutputFormat.CJS,
        target: "node22",
        sourceMap: true,
        // Bundle everything, including the AWS SDK pieces we use, so the code doesn't depend on
        // whatever SDK version the Lambda runtime happens to ship. pg-native is an optional
        // native add-on that `pg` only loads if asked; leave it out.
        externalModules: ["pg-native"],
      },
    };
    const dbEnv = {
      DB_HOST: db.dbInstanceEndpointAddress,
      DB_PORT: db.dbInstanceEndpointPort,
      DB_NAME,
      DB_SSL: String(config.dbSsl),
      NODE_OPTIONS: "--enable-source-maps",
      // Lambda Node runtimes ship the RDS certificate authorities but don't load them by default.
      ...(config.dbSsl ? { NODE_EXTRA_CA_CERTS: "/var/runtime/ca-cert.pem" } : {}),
    };

    const apiFn = new NodejsFunction(this, "ApiFn", {
      ...shared,
      entry: path.join(repoRoot, "apps/api/src/lambda.ts"),
      memorySize: 512,
      timeout: Duration.seconds(15),
      environment: { ...dbEnv, DB_USER: DB_APP_USER, DB_AUTH: "iam" },
      logGroup: new logs.LogGroup(this, "ApiLogs", { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: removalPolicyWithoutSnapshot(config) }),
    });
    db.grantConnect(apiFn, DB_APP_USER);

    const migrateFn = new NodejsFunction(this, "MigrateFn", {
      ...shared,
      entry: path.join(repoRoot, "apps/api/src/migrate.ts"),
      memorySize: 256,
      timeout: Duration.minutes(2),
      environment: dbEnv,
      logGroup: new logs.LogGroup(this, "MigrateLogs", { retention: logs.RetentionDays.ONE_MONTH, removalPolicy: removalPolicyWithoutSnapshot(config) }),
      bundling: {
        ...shared.bundling,
        // Ship the SQL migration files next to the bundle (migrate.ts reads ./drizzle).
        commandHooks: {
          beforeBundling: () => [],
          beforeInstall: () => [],
          afterBundling: (inputDir, outputDir) => [
            `node -e "require('fs').cpSync(process.argv[1], process.argv[2], { recursive: true })" "${path.join(inputDir, "apps/api/drizzle")}" "${path.join(outputDir, "drizzle")}"`,
          ],
        },
      },
    });

    const httpApi = new apigw.HttpApi(this, "HttpApi", {
      description: "Budget app API",
      createDefaultStage: true,
    });
    // Throttling: one shared limit for all callers (see apiThrottle in lib/config.ts). Protects the database
    // (and the bill) from a runaway client or abuse.
    const stage = httpApi.defaultStage?.node.defaultChild as apigw.CfnStage;
    stage.defaultRouteSettings = {
      throttlingRateLimit: config.apiThrottle.ratePerSecond,
      throttlingBurstLimit: config.apiThrottle.burst,
    };

    httpApi.addRoutes({
      path: "/api/v1/{proxy+}",
      methods: [apigw.HttpMethod.ANY],
      integration: new HttpLambdaIntegration("ApiIntegration", apiFn),
      authorizer: new HttpJwtAuthorizer("CognitoAuthorizer", props.issuerUrl, {
        jwtAudience: [props.appClientId],
      }),
    });

    new CfnOutput(this, "ApiId", { value: httpApi.apiId });
    new CfnOutput(this, "ApiUrl", {
      // Floci serves HTTP APIs on a *.localhost.floci.io hostname that resolves to 127.0.0.1.
      value: config.name === "local" ? `http://${httpApi.apiId}.execute-api.localhost.floci.io:4566` : httpApi.apiEndpoint,
    });
    new CfnOutput(this, "MigrateFunctionName", { value: migrateFn.functionName });
  }
}
