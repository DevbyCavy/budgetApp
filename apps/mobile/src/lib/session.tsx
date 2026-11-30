import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import * as SecureStore from "expo-secure-store";
import { useQueryClient } from "@tanstack/react-query";
import { api, setAuth } from "./api";
import { AuthError, decodeJwt, deleteUser, refresh, revoke, signIn as cognitoSignIn, type Tokens } from "./cognito/client";
import { AUTH_MODE, COGNITO } from "./config";

/**
 * Who is signed in, in one of two modes (see config.ts):
 *
 * - dev: the user types any ID, sent as `x-dev-user`, which only the local API (`pnpm dev`) trusts.
 * - cognito: real accounts. Tokens work like this:
 *   - the access token (1 hour) goes with every API call, and is kept in memory only;
 *   - the refresh token (30 days) is kept in the iOS Keychain via SecureStore, and swapped for a
 *     new access token when the old one is about to expire, or when the app starts.
 *   Sign-out revokes the refresh token at Cognito, then forgets it.
 *
 * Screens only use `status`, `userLabel` and the sign-in/out functions.
 */

type Status = "loading" | "signedOut" | "signedIn";

interface Session {
  status: Status;
  /** What to show as "Signed in as": the email (Cognito) or the dev ID. */
  userLabel: string | null;
  /** Dev mode only. */
  signInDev: (userId: string) => Promise<void>;
  /** Cognito mode only. Throws AuthError with a message fit to show. */
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  /**
   * Deletes the user's data (API) and then their sign-in account (Cognito), then signs out.
   * Cognito mode asks for the password again first, so an unlocked phone isn't enough.
   */
  deleteAccount: (password?: string) => Promise<void>;
}

const DEV_KEY = "dev-user-id";
const REFRESH_KEY = "cognito-refresh-token";
/**
 * Keychain protection for the refresh token: readable only while the phone is unlocked, and never
 * copied to another device through a backup or iCloud Keychain. (SecureStore's default is "when
 * unlocked", which does travel with encrypted backups.)
 */
const KEYCHAIN = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
/** Refresh this long before the access token expires, so a request never goes out with a dead one. */
const REFRESH_MARGIN_MS = 60_000;

const SessionContext = createContext<Session | null>(null);

const emailOf = (t: Tokens) => (decodeJwt(t.idToken).email as string | undefined) ?? null;

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [status, setStatus] = useState<Status>("loading");
  const [userLabel, setUserLabel] = useState<string | null>(null);
  // Tokens live in a ref, not state: they change every hour and nothing should re-render for that.
  const tokens = useRef<Tokens | null>(null);
  const refreshing = useRef<Promise<Tokens> | null>(null);
  // Dev mode's user ID, read by the headers callback.
  const devUserId = useRef<string | null>(null);

  const clear = useCallback(async () => {
    tokens.current = null;
    devUserId.current = null;
    await Promise.all([SecureStore.deleteItemAsync(REFRESH_KEY), SecureStore.deleteItemAsync(DEV_KEY)]).catch(() => {});
    queryClient.clear();
    setUserLabel(null);
    setStatus("signedOut");
  }, [queryClient]);

  /** One refresh at a time, however many requests ask for it at once. */
  const refreshTokens = useCallback(async (): Promise<Tokens> => {
    const current = tokens.current;
    if (!COGNITO || !current?.refreshToken) throw new AuthError("signed_out", "Signed out");
    refreshing.current ??= refresh(COGNITO, current.refreshToken)
      .then((t) => {
        tokens.current = t;
        setUserLabel(emailOf(t));
        return t;
      })
      .finally(() => (refreshing.current = null));
    return refreshing.current;
  }, []);

  useEffect(() => {
    setAuth({
      headers: async (forceRefresh): Promise<Record<string, string>> => {
        if (AUTH_MODE === "dev") {
          return devUserId.current ? { "x-dev-user": devUserId.current } : {};
        }
        let t = tokens.current;
        if (!t) return {};
        if (forceRefresh || t.expiresAt - Date.now() < REFRESH_MARGIN_MS) {
          try {
            t = await refreshTokens();
          } catch (e) {
            // Refresh token expired or revoked: the user has to sign in again. Anything else
            // (usually no network) fails this request, and the screen offers a retry.
            if (e instanceof AuthError && e.code === "NotAuthorizedException") {
              await clear();
              return {};
            }
            throw e;
          }
        }
        return { authorization: `Bearer ${t.accessToken}` };
      },
      onUnauthorized: () => {
        if (AUTH_MODE === "cognito") clear();
      },
    });
  }, [clear, refreshTokens]);

  // Restore the session on start.
  useEffect(() => {
    (async () => {
      if (AUTH_MODE === "dev") {
        const id = await SecureStore.getItemAsync(DEV_KEY).catch(() => null);
        devUserId.current = id;
        setUserLabel(id);
        setStatus(id ? "signedIn" : "signedOut");
        return;
      }
      const refreshToken = await SecureStore.getItemAsync(REFRESH_KEY).catch(() => null);
      if (!refreshToken || !COGNITO) return setStatus("signedOut");
      try {
        tokens.current = await refresh(COGNITO, refreshToken);
        // Re-save with the current Keychain setting; this moves tokens stored by older builds onto it.
        await SecureStore.setItemAsync(REFRESH_KEY, refreshToken, KEYCHAIN).catch(() => {});
        setUserLabel(emailOf(tokens.current));
        setStatus("signedIn");
      } catch (e) {
        if (e instanceof AuthError && e.code === "network_error") {
          // Offline at launch: stay signed in with an expired token. The first API call refreshes
          // again, and the "can't connect" screen offers a retry until it works.
          tokens.current = { accessToken: "", idToken: "", refreshToken, expiresAt: 0 };
          setStatus("signedIn");
        } else {
          await clear();
        }
      }
    })();
  }, [clear]);

  const signInDev = useCallback(async (id: string) => {
    await SecureStore.setItemAsync(DEV_KEY, id);
    devUserId.current = id;
    setUserLabel(id);
    setStatus("signedIn");
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    if (!COGNITO) throw new AuthError("not_configured", "Cognito isn't configured");
    const t = await cognitoSignIn(COGNITO, email, password);
    if (t.refreshToken) await SecureStore.setItemAsync(REFRESH_KEY, t.refreshToken, KEYCHAIN);
    tokens.current = t;
    setUserLabel(emailOf(t) ?? email);
    setStatus("signedIn");
  }, []);

  const signOut = useCallback(async () => {
    const refreshToken = tokens.current?.refreshToken;
    // Best effort: sign out locally even if Cognito can't be reached.
    if (COGNITO && refreshToken) await revoke(COGNITO, refreshToken).catch(() => {});
    await clear();
  }, [clear]);

  const deleteAccount = useCallback(
    async (password?: string) => {
      if (AUTH_MODE === "cognito") {
        if (!COGNITO || !userLabel) throw new AuthError("signed_out", "Signed out");
        if (!password) throw new AuthError("password_required", "Enter your password");
        // Re-check the password; this also gives a fresh access token for the two calls below.
        const fresh = await cognitoSignIn(COGNITO, userLabel, password);
        tokens.current = fresh;
        // Data first: if the app stops halfway, signing in again finds no profile and the user
        // can simply delete again. The other order could leave data with no way to reach it.
        await api("/me", { method: "DELETE" });
        await deleteUser(COGNITO, fresh.accessToken);
      } else {
        await api("/me", { method: "DELETE" });
      }
      await clear();
    },
    [clear, userLabel],
  );

  const value = useMemo(
    () => ({ status, userLabel, signInDev, signIn, signOut, deleteAccount }),
    [status, userLabel, signInDev, signIn, signOut, deleteAccount],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside SessionProvider");
  return s;
}
