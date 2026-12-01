import { useEffect, useState } from "react";
import { AppState, Platform, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { focusManager, QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { API_URL } from "@/lib/api";
import { AUTH_MODE } from "@/lib/config";
import { useProfile } from "@/lib/queries";
import { SessionProvider, useSession } from "@/lib/session";
import { Button, ErrorText, Loading, Muted, styles } from "@/ui/components";
import { colors } from "@/ui/theme";

// Refetch when the app comes back to the foreground (TanStack's React Native recipe).
function useAppFocus() {
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => {
      if (Platform.OS !== "web") focusManager.setFocused(s === "active");
    });
    return () => sub.remove();
  }, []);
}

export default function RootLayout() {
  const [queryClient] = useState(() => new QueryClient({ defaultOptions: { queries: { retry: 1, staleTime: 30_000 } } }));
  useAppFocus();
  return (
    <QueryClientProvider client={queryClient}>
      <SessionProvider>
        <StatusBar style="dark" />
        <Navigation />
      </SessionProvider>
    </QueryClientProvider>
  );
}

function Navigation() {
  const session = useSession();
  const signedIn = session.status === "signedIn";
  const profile = useProfile(signedIn);

  if (session.status === "loading" || (signedIn && profile.isPending)) return <Loading />;
  if (signedIn && profile.isError) return <CantConnect error={profile.error} onRetry={() => profile.refetch()} />;

  const hasProfile = signedIn && !!profile.data;
  const modal = { presentation: "modal" as const };
  // Signed-out screens after the first: a back button and no title bar clutter.
  const authStep = { title: "", headerShadowVisible: false, headerStyle: { backgroundColor: colors.background } };
  return (
    <Stack
      screenOptions={{
        headerTintColor: colors.text,
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerTitleStyle: { fontSize: 17, fontWeight: "600" },
        headerBackButtonDisplayMode: "minimal",
        contentStyle: { backgroundColor: colors.background },
      }}
    >
      <Stack.Protected guard={!signedIn}>
        <Stack.Screen name="sign-in" options={{ headerShown: false }} />
        <Stack.Screen name="sign-up" options={authStep} />
        <Stack.Screen name="confirm" options={authStep} />
        <Stack.Screen name="forgot-password" options={authStep} />
        <Stack.Screen name="reset-password" options={authStep} />
      </Stack.Protected>
      <Stack.Protected guard={signedIn && !hasProfile}>
        <Stack.Screen name="onboarding" options={{ title: "Welcome" }} />
      </Stack.Protected>
      <Stack.Protected guard={hasProfile}>
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="add-income" options={{ ...modal, title: "Add income" }} />
        <Stack.Screen name="add-expense" options={{ ...modal, title: "Add expense" }} />
        <Stack.Screen name="goal-new" options={{ ...modal, title: "New goal" }} />
        <Stack.Screen name="fund-withdraw" options={{ ...modal, title: "Withdraw from fund" }} />
        <Stack.Screen name="fund-add" options={{ ...modal, title: "Add to fund" }} />
        <Stack.Screen name="convert" options={{ ...modal, title: "Convert currency" }} />
        <Stack.Screen name="goal/[id]" options={{ title: "Goal" }} />
        <Stack.Screen name="income/[id]" options={{ title: "Income" }} />
        <Stack.Screen name="expense/[id]" options={{ title: "Expense" }} />
        <Stack.Screen name="delete-account" options={{ title: "Delete account" }} />
      </Stack.Protected>
    </Stack>
  );
}

function CantConnect({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const { signOut } = useSession();
  return (
    <View style={[styles.center, { gap: 16, alignItems: "stretch" }]}>
      <ErrorText error={error} />
      <Muted>
        {AUTH_MODE === "cognito"
          ? "Make sure Floci is running on your PC (pnpm floci:up) and the stack is deployed, and that your phone is on the same Wi-Fi."
          : "Make sure the API is running on your PC (pnpm dev) and that your phone is on the same Wi-Fi."}{" "}
        The app is calling {API_URL}.
      </Muted>
      <Button title="Try again" onPress={onRetry} />
      <Button title="Sign out" variant="secondary" onPress={signOut} />
    </View>
  );
}
