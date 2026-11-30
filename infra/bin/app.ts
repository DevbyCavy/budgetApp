import { App, CfnOutput, Tags } from "aws-cdk-lib";
import { ApiStack } from "../lib/api-stack";
import { AuthStack } from "../lib/auth-stack";
import { CiStack } from "../lib/ci-stack";
import { getConfig } from "../lib/config";
import { DataStack } from "../lib/data-stack";
import { NetworkStack } from "../lib/network-stack";

/**
 * The CDK app: four stacks per environment, deployed in dependency order.
 *
 *   Network ──► Data (RDS) ──┐
 *         └─────────────────┴──► Api (Lambda + API Gateway) ◄── Auth (Cognito)
 *
 * CDK turns this TypeScript into CloudFormation templates (`cdk synth` writes them to cdk.out/),
 * and CloudFormation creates, updates or deletes the real resources to match.
 */
const app = new App();
const config = getConfig(app.node.tryGetContext("env"));
const env = { account: config.account, region: config.region };
const prefix = `Budget-${config.name}`;

const network = new NetworkStack(app, `${prefix}-Network`, { env, config });

const data = new DataStack(app, `${prefix}-Data`, { env, config, vpc: network.vpc, dbSg: network.dbSg });
new CfnOutput(data, "DbSecretArn", { value: data.db.secret!.secretArn });

const auth = new AuthStack(app, `${prefix}-Auth`, { env, config });
new CfnOutput(auth, "UserPoolId", { value: auth.userPool.userPoolId });
new CfnOutput(auth, "AppClientId", { value: auth.appClient.userPoolClientId });

new ApiStack(app, `${prefix}-Api`, {
  env,
  config,
  vpc: network.vpc,
  lambdaSg: network.lambdaSg,
  db: data.db,
  issuerUrl: auth.issuerUrl,
  appClientId: auth.appClient.userPoolClientId,
});

// GitHub Actions deploy role (OIDC). Real AWS only, and deployed by hand: see lib/ci-stack.ts.
if (config.githubRepo) new CiStack(app, `BudgetCi-${config.name}`, { env, config });

// Tags show up in the AWS console and on the bill, so costs can be split per environment.
Tags.of(app).add("project", "budget-app");
Tags.of(app).add("env", config.name);
