import Constants from "expo-constants";

/**
 * Where the app talks to, read from EXPO_PUBLIC_* variables at build time.
 *
 * - Nothing set: local development. The API runs on this PC (`pnpm dev`, port 3000) and sign-in is
 *   the dev picker, which the local API trusts.
 * - EXPO_PUBLIC_AUTH=cognito: real accounts in a Cognito user pool, and the API behind API Gateway.
 *   `pnpm infra:mobile-env` writes these into apps/mobile/.env.local from the deployed stack.
 *
 * `{host}` in a URL is replaced with the address of the PC running the Expo dev server, so the
 * phone reaches Floci on the PC even when its Wi-Fi address changes.
 */
const devHost = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";
const withHost = (url: string) => url.replace("{host}", devHost);

export const API_URL = withHost(process.env.EXPO_PUBLIC_API_URL ?? "http://{host}:3000/api/v1");

export type AuthMode = "dev" | "cognito";
export const AUTH_MODE: AuthMode = process.env.EXPO_PUBLIC_AUTH === "cognito" ? "cognito" : "dev";

export interface CognitoConfig {
  region: string;
  userPoolId: string;
  clientId: string;
  /** Cognito's API address. Real AWS: https://cognito-idp.<region>.amazonaws.com/ */
  endpoint: string;
}

function readCognitoConfig(): CognitoConfig | null {
  if (AUTH_MODE !== "cognito") return null;
  const region = process.env.EXPO_PUBLIC_COGNITO_REGION;
  const userPoolId = process.env.EXPO_PUBLIC_COGNITO_USER_POOL_ID;
  const clientId = process.env.EXPO_PUBLIC_COGNITO_CLIENT_ID;
  if (!region || !userPoolId || !clientId) {
    throw new Error("EXPO_PUBLIC_AUTH=cognito needs EXPO_PUBLIC_COGNITO_REGION, _USER_POOL_ID and _CLIENT_ID. Run `pnpm infra:mobile-env`.");
  }
  const endpoint = withHost(process.env.EXPO_PUBLIC_COGNITO_ENDPOINT ?? `https://cognito-idp.${region}.amazonaws.com`);
  return { region, userPoolId, clientId, endpoint: endpoint.replace(/\/?$/, "/") };
}

export const COGNITO = readCognitoConfig();
