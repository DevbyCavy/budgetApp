import { Duration, Stack, type StackProps } from "aws-cdk-lib";
import * as cognito from "aws-cdk-lib/aws-cognito";
import type { Construct } from "constructs";
import { removalPolicyWithoutSnapshot, type EnvConfig } from "./config";

/**
 * AUTH: who the user is (Amazon Cognito).
 *
 * - A user pool is a managed user directory: sign-up, sign-in, password rules, MFA, password
 *   reset. We write no password code ourselves.
 * - On sign-in Cognito returns signed JWTs (JSON Web Tokens). The app sends the access token
 *   with every API call; API Gateway checks the signature before our code ever runs.
 * - The app client is how the mobile app talks to the pool. It has no client secret, because
 *   anything shipped inside a phone app can be extracted.
 */
export class AuthStack extends Stack {
  readonly userPool: cognito.UserPool;
  readonly appClient: cognito.UserPoolClient;
  /** The `iss` value in this pool's tokens; the API's JWT authorizer trusts only this issuer. */
  readonly issuerUrl: string;

  constructor(scope: Construct, id: string, props: StackProps & { config: EnvConfig }) {
    super(scope, id, props);
    const { config } = props;

    this.userPool = new cognito.UserPool(this, "Users", {
      selfSignUpEnabled: true,
      signInAliases: { email: true },
      autoVerify: { email: true },
      passwordPolicy: { minLength: 10, requireLowercase: true, requireUppercase: true, requireDigits: true, requireSymbols: false },
      mfa: cognito.Mfa.OPTIONAL,
      mfaSecondFactor: { otp: true, sms: false },
      accountRecovery: cognito.AccountRecovery.EMAIL_ONLY,
      removalPolicy: removalPolicyWithoutSnapshot(config),
    });

    this.appClient = this.userPool.addClient("MobileApp", {
      generateSecret: false,
      // SRP never sends the password itself. USER_PASSWORD is for scripts (infra/scripts/smoke.ts).
      authFlows: { userSrp: true, userPassword: true },
      accessTokenValidity: Duration.hours(1),
      idTokenValidity: Duration.hours(1),
      refreshTokenValidity: Duration.days(30),
      preventUserExistenceErrors: true,
    });

    this.issuerUrl = config.jwtIssuerBase
      ? `${config.jwtIssuerBase}/${this.userPool.userPoolId}`
      : `https://cognito-idp.${this.region}.amazonaws.com/${this.userPool.userPoolId}`;
  }
}
