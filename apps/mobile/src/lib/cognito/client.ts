import * as Crypto from "expo-crypto";
import type { CognitoConfig } from "../config";
import { answerPasswordVerifier, startSrp, type PasswordVerifierChallenge } from "./srp";

/**
 * A small client for Cognito's user pool API, called with plain fetch.
 *
 * Every call here is one the app is allowed to make with no AWS credentials at all: the app
 * client ID is public (it ships inside the app) and has no secret. The operations are named
 * after Cognito's API (SignUp, InitiateAuth, ...); see
 * https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/
 *
 * Why not AWS Amplify? It needs native modules (so no Expo Go) and is much larger than the
 * handful of calls the app makes.
 */

export interface Tokens {
  accessToken: string;
  idToken: string;
  /** Only on sign-in; a refresh returns new access and ID tokens but keeps the same refresh token. */
  refreshToken?: string;
  /** When the access token expires, in ms since the epoch. */
  expiresAt: number;
}

/** A Cognito error, with a message fit to show the user. `code` is Cognito's exception name. */
export class AuthError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const FRIENDLY: Record<string, string> = {
  NotAuthorizedException: "Incorrect email or password.",
  // Real Cognito hides unknown emails behind NotAuthorizedException (preventUserExistenceErrors);
  // Floci doesn't, so say the same thing rather than reveal which emails have accounts.
  UserNotFoundException: "Incorrect email or password.",
  UsernameExistsException: "There's already an account with this email. Sign in instead.",
  CodeMismatchException: "That code isn't right. Check the most recent email we sent.",
  ExpiredCodeException: "That code has expired. Send a new one.",
  InvalidPasswordException: "That password doesn't meet the rules below.",
  LimitExceededException: "Too many attempts. Wait a few minutes, then try again.",
  TooManyRequestsException: "Too many attempts. Wait a few minutes, then try again.",
  TooManyFailedAttemptsException: "Too many attempts. Wait a few minutes, then try again.",
  CodeDeliveryFailureException: "We couldn't send the email. Check the address and try again.",
  InvalidParameterException: "Check your email address and try again.",
};

async function call<T>(config: CognitoConfig, operation: string, body: object): Promise<T> {
  let res: Response;
  try {
    res = await fetch(config.endpoint, {
      method: "POST",
      headers: {
        "content-type": "application/x-amz-json-1.1",
        "x-amz-target": `AWSCognitoIdentityProviderService.${operation}`,
      },
      body: JSON.stringify(body),
    });
  } catch {
    throw new AuthError("network_error", `Can't reach the sign-in service at ${config.endpoint}`);
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    // "__type" is the exception name, sometimes prefixed with a namespace ("...#NotAuthorizedException").
    const code = String(data.__type ?? "UnknownError").split("#").pop()!;
    throw new AuthError(code, FRIENDLY[code] ?? data.message ?? "Something went wrong. Try again.");
  }
  return data as T;
}

interface AuthResult {
  AuthenticationResult?: { AccessToken: string; IdToken: string; RefreshToken?: string; ExpiresIn: number };
  ChallengeName?: string;
  ChallengeParameters?: Record<string, string>;
  Session?: string;
}

function toTokens(result: AuthResult): Tokens {
  const r = result.AuthenticationResult;
  if (!r) {
    // e.g. SOFTWARE_TOKEN_MFA once a user turns on authenticator-app MFA. Not built yet.
    throw new AuthError("unsupported_challenge", `This account needs a sign-in step the app doesn't support yet (${result.ChallengeName}).`);
  }
  return {
    accessToken: r.AccessToken,
    idToken: r.IdToken,
    refreshToken: r.RefreshToken,
    expiresAt: Date.now() + r.ExpiresIn * 1000,
  };
}

/** Sign in with SRP: the password itself is never sent (see srp.ts). */
export async function signIn(config: CognitoConfig, email: string, password: string): Promise<Tokens> {
  const srp = startSrp((n) => Crypto.getRandomBytes(n));
  const start = await call<AuthResult>(config, "InitiateAuth", {
    ClientId: config.clientId,
    AuthFlow: "USER_SRP_AUTH",
    AuthParameters: { USERNAME: email, SRP_A: srp.srpA },
  });
  if (start.ChallengeName !== "PASSWORD_VERIFIER" || !start.ChallengeParameters) return toTokens(start);
  const responses = answerPasswordVerifier(
    srp,
    config.userPoolId,
    password,
    start.ChallengeParameters as unknown as PasswordVerifierChallenge,
  );
  const done = await call<AuthResult>(config, "RespondToAuthChallenge", {
    ClientId: config.clientId,
    ChallengeName: "PASSWORD_VERIFIER",
    ChallengeResponses: responses,
    Session: start.Session,
  });
  return toTokens(done);
}

/** Swap the long-lived refresh token (30 days) for fresh short-lived access and ID tokens (1 hour). */
export async function refresh(config: CognitoConfig, refreshToken: string): Promise<Tokens> {
  const result = await call<AuthResult>(config, "InitiateAuth", {
    ClientId: config.clientId,
    AuthFlow: "REFRESH_TOKEN_AUTH",
    AuthParameters: { REFRESH_TOKEN: refreshToken },
  });
  return { ...toTokens(result), refreshToken };
}

/** Invalidates the refresh token, so a copied token can't be used after sign-out. */
export function revoke(config: CognitoConfig, refreshToken: string) {
  return call(config, "RevokeToken", { ClientId: config.clientId, Token: refreshToken });
}

export function signUp(config: CognitoConfig, email: string, password: string) {
  return call<{ UserConfirmed: boolean }>(config, "SignUp", {
    ClientId: config.clientId,
    Username: email,
    Password: password,
    UserAttributes: [{ Name: "email", Value: email }],
  });
}

export function confirmSignUp(config: CognitoConfig, email: string, code: string) {
  return call(config, "ConfirmSignUp", { ClientId: config.clientId, Username: email, ConfirmationCode: code });
}

export function resendCode(config: CognitoConfig, email: string) {
  return call(config, "ResendConfirmationCode", { ClientId: config.clientId, Username: email });
}

export function forgotPassword(config: CognitoConfig, email: string) {
  return call(config, "ForgotPassword", { ClientId: config.clientId, Username: email });
}

export function confirmForgotPassword(config: CognitoConfig, email: string, code: string, password: string) {
  return call(config, "ConfirmForgotPassword", { ClientId: config.clientId, Username: email, ConfirmationCode: code, Password: password });
}

/** Deletes the signed-in user's own Cognito account. Needs only their access token. */
export function deleteUser(config: CognitoConfig, accessToken: string) {
  return call(config, "DeleteUser", { AccessToken: accessToken });
}

/** Reads a JWT's payload. Only for display and expiry; API Gateway does the real signature check. */
export function decodeJwt(token: string): Record<string, unknown> {
  const part = token.split(".")[1] ?? "";
  const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
  try {
    // base64 → bytes → UTF-8 text, without TextDecoder (not guaranteed on Hermes).
    const percentEncoded = Array.from(atob(b64), (c) => `%${c.charCodeAt(0).toString(16).padStart(2, "0")}`).join("");
    return JSON.parse(decodeURIComponent(percentEncoded));
  } catch {
    return {};
  }
}

/** The user pool's password policy (infra/lib/auth-stack.ts), shown and checked before submitting. */
export const PASSWORD_RULES: { label: string; test: (pw: string) => boolean }[] = [
  { label: "At least 10 characters", test: (pw) => pw.length >= 10 },
  { label: "An uppercase letter", test: (pw) => /[A-Z]/.test(pw) },
  { label: "A lowercase letter", test: (pw) => /[a-z]/.test(pw) },
  { label: "A number", test: (pw) => /\d/.test(pw) },
];
