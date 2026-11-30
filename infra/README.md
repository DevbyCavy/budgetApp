# infra: the AWS backend as code (CDK)

This folder describes the whole cloud backend in TypeScript with the **AWS CDK**. CDK turns it into
**CloudFormation** templates, and CloudFormation creates the real resources.

For now it deploys to **[Floci](https://github.com/floci-io/floci)**, a free AWS emulator running in
Docker on this PC, so nothing is billed. The same code deploys to real AWS later. Only
`lib/config.ts` knows the difference.

## Run it

From the repo root, with Docker Desktop running:

```powershell
npx -y pnpm@9.15.0 floci:up          # start Floci (http://localhost:4566)
npx -y pnpm@9.15.0 infra:bootstrap   # once per fresh Floci volume: CDK's own staging resources
npx -y pnpm@9.15.0 infra:deploy      # create or update all four stacks (~20 s)
npx -y pnpm@9.15.0 infra:migrate     # apply DB migrations, create the app_user role
npx -y pnpm@9.15.0 infra:smoke       # sign in with Cognito and call the API end to end
npx -y pnpm@9.15.0 infra:destroy     # delete everything
```

Other useful commands:

- `npx -y pnpm@9.15.0 infra:synth`: build the **staging** templates into `infra/cdk.out/` without
  deploying. Open them to see exactly what CDK would ask AWS for.
- `aws --profile floci <service> <command>`: poke at the emulator with the normal AWS CLI, for
  example `aws --profile floci cloudformation list-stacks` or `aws --profile floci lambda list-functions`.
- Floci's web console: http://localhost:4566/_floci/ui

The first `infra:migrate` and the first API call each take up to a minute, because Floci downloads
the Node 22 Lambda image and starts a container. After that, calls are quick.

## What gets built

```
 phone ──HTTPS + JWT──► API Gateway (HTTP API) ──► Lambda: api ──IAM token──► RDS Postgres
   │                     └ JWT authorizer                  (in VPC)                (in VPC, private)
   └──sign in──► Cognito user pool                                                     ▲
                                                     Lambda: migrate (in VPC) ─────────┘
                                                       ▲ master password passed in by `infra:migrate`
```

| Stack | File | What it teaches |
| --- | --- | --- |
| `Budget-<env>-Network` | `lib/network-stack.ts` | VPCs, subnets across availability zones, security groups as firewalls, and why there's no NAT Gateway |
| `Budget-<env>-Data` | `lib/data-stack.ts` | RDS, generated secrets in Secrets Manager, encryption at rest, IAM database authentication |
| `Budget-<env>-Auth` | `lib/auth-stack.ts` | Cognito user pools, app clients, JWTs |
| `Budget-<env>-Api` | `lib/api-stack.ts` | Lambda bundling, Lambdas inside a VPC, least-privilege IAM roles, HTTP APIs, JWT authorizers, throttling |

The database lives in its own stack, so the API can be redeployed or deleted without touching data.

## Floci vs real AWS

What carries over exactly: the templates, resource wiring, Lambda code and runtime, Cognito tokens
and the JWT authorizer, RDS on real Postgres 16 with IAM token login, and CloudFormation's
create/update/delete behaviour.

What Floci does **not** model, so check it on the first real deploy:

- **Network isolation.** VPCs, subnets and security groups are recorded but not enforced on Windows.
  On AWS, the Lambdas really can't reach the internet, and the database really only accepts the
  Lambda security group.
- **IAM permissions.** Floci doesn't check them by default. A missing permission that works here
  fails on AWS with `AccessDenied`. The api role only has `rds-db:connect` for `app_user`.
- **Throttling.** Floci accepts the API's throttle settings but doesn't report or enforce them.
  The staging template carries them (`cdk synth`), and real API Gateway enforces them.
- **Cost and speed.** No bill here. On AWS, RDS (`db.t4g.micro`) is the main cost, and VPC Lambdas
  have real cold starts.
- **TLS to the database.** `dbSsl` is off locally because Floci's RDS proxy has no TLS. Staging and
  prod require it, with `NODE_EXTRA_CA_CERTS` pointing the Lambdas at the RDS certificate authorities
  that ship in the runtime.

Local-only settings, all in `lib/config.ts` or `docker-compose.yml`:

- Floci runs at a fixed IP, `172.30.0.10`, with `FLOCI_SECURITY_ALLOW_PRIVATE_JWT_TARGETS=true`.
  Floci's JWT authorizer only fetches signing keys from an `http://` issuer when it's a literal
  private IP, so the local issuer is `http://172.30.0.10:4566/<pool-id>`. On AWS it's the standard
  `https://cognito-idp.<region>.amazonaws.com/<pool-id>`.
- Lambdas run on x86 locally (this PC), and on ARM/Graviton on AWS (cheaper).
- Local stacks use `DESTROY` removal; staging keeps a final DB snapshot, and prod retains everything.

## Before the first real AWS deploy

1. Create the account on the **Free plan**, which can't charge you, or the Paid plan with budget
   alerts at US$5/15/25 first.
2. Set up an IAM Identity Center user. Never use root. Then `aws configure sso`.
3. Settle the region (open question in `budget-app-architecture.md`) and update `lib/config.ts`.
4. `npx cdk bootstrap` then `npx cdk deploy "Budget-staging-*" -c env=staging` from `infra/`, with your SSO profile.
5. Run the migrate and smoke scripts against staging. They read `cdk-outputs.<env>.json`.
6. Set up deploys from GitHub (next section).
7. Add per-user limits. API Gateway's throttle (`apiThrottle` in `lib/config.ts`) is one limit
   shared by everyone, so a single signed-up user could use it all up. On real AWS, put **AWS WAF**
   in front of the HTTP API with a rate-based rule (for example 300 requests per 5 minutes per IP).
   It costs about US$6/month (US$5 per web ACL plus US$1 per rule, plus US$0.60 per million
   requests). Floci doesn't emulate WAF, so this can only be tried on AWS.
8. Check the Lambda concurrency quota (Service Quotas → Lambda → Concurrent executions). New
   accounts can start as low as 10, far below what the throttle allows; request an increase
   before launch.

## CI and deploying from GitHub

`.github/workflows/ci.yml` runs on every push and pull request:

| Job | What it proves |
| --- | --- |
| `check` | Typecheck, unit tests, mobile lint, and `infra:synth` (staging templates build, Lambdas bundle) |
| `integration` | The API's integration tests pass on a real Postgres 16, after running the migrations |
| `floci-e2e` | The whole stack deploys to a fresh Floci, migrates, and passes `infra:smoke` |

Two more jobs, `deploy-staging` then `deploy-prod`, run on pushes to `main`. They're off until the
repository variable `AWS_DEPLOY_ENABLED` is `true`.

**No AWS keys are stored in GitHub.** The jobs use **OIDC**: GitHub hands each job a signed token
saying which repo and environment it runs for, and AWS swaps it for credentials that last an hour.
`lib/ci-stack.ts` creates the trust and a small role, `budget-<env>-github-deploy`, that only
accepts tokens from this repo's matching GitHub environment. It can assume the CDK bootstrap roles
(that's how `cdk deploy` works) and invoke the migrate Lambda, read the DB secret and manage smoke
test users, all limited to resources tagged with its own `env`.

To switch it on, per environment (staging first):

1. As an admin, from `infra/`: `npx cdk deploy BudgetCi-staging -c env=staging`. Note the
   `DeployRoleArn` output. CI never deploys this stack, so it can't widen its own permissions.
2. In GitHub, under Settings → Environments, create `staging` and add the variable
   `AWS_DEPLOY_ROLE_ARN` with that ARN. For `prod`, also add yourself under *Required reviewers*,
   so production deploys wait for a click.
   - In both environments, set **Deployment branches and tags** to *Selected branches* → `main`.
     This matters: the role trusts any job that declares `environment: staging`, and GitHub only
     checks the branch if you set this. Without it, anyone who can push a branch could edit the
     workflow on that branch and deploy from it.
3. Under Settings → Secrets and variables → Actions → Variables, add `AWS_DEPLOY_ENABLED` = `true`.

## Troubleshooting

- **`docker compose down` says the network has active endpoints:** Floci leaves helper containers
  named `floci-aws-*`. Remove them with `docker rm -f <name>`, then try again.
- **Lambda calls hang for a minute:** first-time image pull or container start. Check with
  `docker logs budgetapp-floci-1`.
- **The PC runs low on memory:** each Lambda and the database is its own container. Idle Lambda
  containers stop after 2 minutes. `infra:destroy` removes everything.
