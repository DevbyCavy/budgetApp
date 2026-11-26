import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import * as SecureStore from "expo-secure-store";
import { useQueryClient } from "@tanstack/react-query";
import { setAuthUser } from "./api";

// Dev sign-in until Cognito exists: the user picks an ID, which the local API trusts.
// Swap signIn/signOut for Cognito here; screens only see `status`.
const KEY = "dev-user-id";

type Status = "loading" | "signedOut" | "signedIn";

interface Session {
  status: Status;
  userId: string | null;
  signIn: (userId: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const SessionContext = createContext<Session | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [userId, setUserId] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>("loading");

  useEffect(() => {
    SecureStore.getItemAsync(KEY)
      .catch(() => null)
      .then((stored) => {
        setAuthUser(stored);
        setUserId(stored);
        setStatus(stored ? "signedIn" : "signedOut");
      });
  }, []);

  const signIn = useCallback(async (id: string) => {
    await SecureStore.setItemAsync(KEY, id);
    setAuthUser(id);
    setUserId(id);
    setStatus("signedIn");
  }, []);

  const signOut = useCallback(async () => {
    await SecureStore.deleteItemAsync(KEY);
    setAuthUser(null);
    queryClient.clear();
    setUserId(null);
    setStatus("signedOut");
  }, [queryClient]);

  const value = useMemo(() => ({ status, userId, signIn, signOut }), [status, userId, signIn, signOut]);
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): Session {
  const s = useContext(SessionContext);
  if (!s) throw new Error("useSession must be used inside SessionProvider");
  return s;
}
