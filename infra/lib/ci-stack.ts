import { CfnOutput, Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as iam from "aws-cdk-lib/aws-iam";
import type { Construct } from "constructs";
import type { EnvConfig } from "./config";

/**
 * CI: lets GitHub Actions deploy to this AWS account without any stored AWS keys.
 *
 * How OIDC (OpenID Connect) works here:
 * 1. Each GitHub Actions job can ask GitHub for a short-lived signed token (a JWT) that says
 *    "I am repo X, running for environment Y".
 * 2. The account trusts GitHub's token issuer (the OIDC provider below), and the role's trust
 *    policy only accepts tokens from our repo AND the matching GitHub environment.
 * 3. The job swaps the token for temporary AWS credentials (sts:AssumeRoleWithWebIdentity),
 *    valid for one hour. Nothing long-lived ever sits in GitHub secrets, so there's nothing to leak.
 *
 * The role itself can do very little. `cdk deploy` works by assuming the roles that
 * `cdk bootstrap` created (cdk-hnb659fds-*), so that is most of what it's allowed. The rest is
 * exactly what `infra/scripts/migrate.ts` and `smoke.ts` call, limited by tag to this env's resources.
 *
 * Deployed by hand, once per account, by an admin:
 *   cdk deploy BudgetCi-staging -c env=staging
 * It's named BudgetCi-<env>, not Budget-<env>-Ci, so CI's `cdk deploy "Budget-<env>-*"` never
 * changes its own permissions. Not deployed to Floci (there's no GitHub token to test it with).
 */
export class CiStack extends Stack {
  constructor(scope: Construct, id: string, props: StackProps & { config: EnvConfig }) {
    super(scope, id, props);
    const { config } = props;
    if (!config.githubRepo) throw new Error(`env ${config.name} has no githubRepo in lib/config.ts`);

    // One per account. If another stack already created it, import it instead with
    // iam.OpenIdConnectProvider.fromOpenIdConnectProviderArn(...).
    const github = new iam.OpenIdConnectProvider(this, "GitHubOidc", {
      url: "https://token.actions.githubusercontent.com",
      clientIds: ["sts.amazonaws.com"],
    });

    const role = new iam.Role(this, "DeployRole", {
      roleName: `budget-${config.name}-github-deploy`,
      description: `GitHub Actions deploys of ${config.githubRepo} to ${config.name}`,
      maxSessionDuration: Duration.hours(1),
      assumedBy: new iam.WebIdentityPrincipal(github.openIdConnectProviderArn, {
        StringEquals: {
          "token.actions.githubusercontent.com:aud": "sts.amazonaws.com",
          // Only jobs that declare `environment: <env>`. GitHub environments can require a
          // reviewer's approval, which is how prod deploys get a human gate. The token doesn't
          // say which branch, so restrict each environment's deployment branches to `main` in
          // GitHub too (infra/README.md), or any pushed branch could deploy.
          "token.actions.githubusercontent.com:sub": `repo:${config.githubRepo}:environment:${config.name}`,
        },
      }),
    });

    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "UseCdkBootstrapRoles",
        actions: ["sts:AssumeRole"],
        resources: [`arn:aws:iam::${this.account}:role/cdk-hnb659fds-*-${this.account}-${this.region}`],
      }),
    );

    // Everything in the app is tagged env=<name> (bin/app.ts), so a tag condition limits these
    // to this environment's own Lambda, secret and user pool.
    const ownEnv = { StringEquals: { "aws:ResourceTag/env": config.name } };
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "RunMigrations",
        actions: ["lambda:InvokeFunction", "secretsmanager:GetSecretValue"],
        resources: ["*"],
        conditions: ownEnv,
      }),
    );
    role.addToPolicy(
      new iam.PolicyStatement({
        sid: "SmokeTestUsers",
        actions: ["cognito-idp:AdminCreateUser", "cognito-idp:AdminSetUserPassword", "cognito-idp:AdminDeleteUser"],
        resources: [`arn:aws:cognito-idp:${this.region}:${this.account}:userpool/*`],
        conditions: ownEnv,
      }),
    );

    new CfnOutput(this, "DeployRoleArn", {
      value: role.roleArn,
      description: `Put this in the GitHub environment "${config.name}" as the variable AWS_DEPLOY_ROLE_ARN`,
    });
  }
}
