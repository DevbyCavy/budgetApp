import Constants from "expo-constants";

/**
 * The API base URL. Defaults to port 3000 on the machine running the Expo dev server,
 * which is the PC's LAN address when the iPhone runs the app in Expo Go.
 */
function resolveBaseUrl(): string {
  if (process.env.EXPO_PUBLIC_API_URL) return process.env.EXPO_PUBLIC_API_URL;
  const host = Constants.expoConfig?.hostUri?.split(":")[0] ?? "localhost";
  return `http://${host}:3000/api/v1`;
}

export const API_URL = resolveBaseUrl();

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// Set by the session. Dev auth for now; this becomes the Cognito bearer token.
let authHeaders: Record<string, string> = {};
export function setAuthUser(userId: string | null) {
  authHeaders = userId ? { "x-dev-user": userId } : {};
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: { "content-type": "application/json", ...authHeaders },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "network_error", `Can't reach the server at ${API_URL}`);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Validation errors carry a list of issues; the first one is the most useful to show.
    const message = data?.issues?.[0]?.message ?? data?.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, data?.error ?? "unknown", message);
  }
  return data as T;
}
