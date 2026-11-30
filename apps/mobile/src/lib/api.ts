import { API_URL } from "./config";

export { API_URL };

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

/**
 * Set by the session (session.tsx). `headers(true)` must return headers with a freshly refreshed
 * token; it's used once when the API answers 401. `onUnauthorized` runs if that retry also fails.
 */
interface AuthHooks {
  headers: (forceRefresh: boolean) => Promise<Record<string, string>>;
  onUnauthorized: () => void;
}
let auth: AuthHooks = { headers: async () => ({}), onUnauthorized: () => {} };
export function setAuth(hooks: AuthHooks) {
  auth = hooks;
}

async function send(path: string, init: { method?: string; body?: unknown }, forceRefresh: boolean): Promise<Response> {
  const headers = await auth.headers(forceRefresh);
  try {
    return await fetch(`${API_URL}${path}`, {
      method: init.method ?? "GET",
      headers: { "content-type": "application/json", ...headers },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
  } catch {
    throw new ApiError(0, "network_error", `Can't reach the server at ${API_URL}`);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  let res = await send(path, init, false);
  if (res.status === 401) {
    // The access token may have expired or been revoked: refresh once and retry.
    res = await send(path, init, true);
    if (res.status === 401) auth.onUnauthorized();
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    // Validation errors carry a list of issues; the first one is the most useful to show.
    const message = data?.issues?.[0]?.message ?? data?.message ?? `Request failed (${res.status})`;
    throw new ApiError(res.status, data?.error ?? "unknown", message);
  }
  return data as T;
}
