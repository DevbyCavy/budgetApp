import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { AuthError, resendCode } from "@/lib/cognito/client";
import { looksLikeEmail, normalizeEmail, setPendingSignUp } from "@/lib/cognito/pending";
import { AUTH_MODE, COGNITO } from "@/lib/config";
import { useSession } from "@/lib/session";
import { AuthLayout } from "@/ui/AuthLayout";
import { Button, ErrorText, Field, LinkButton, Muted, PasswordField } from "@/ui/components";

const NOTICES: Record<string, string> = {
  confirmed: "Your email is confirmed. Sign in to continue.",
  reset: "Your password is changed. Sign in with the new one.",
};

export default function SignIn() {
  return AUTH_MODE === "cognito" ? <CognitoSignIn /> : <DevSignIn />;
}

function CognitoSignIn() {
  const { signIn } = useSession();
  const params = useLocalSearchParams<{ email?: string; notice?: string }>();
  // Only known messages: the text comes from the app, never from a link someone else can craft.
  const notice = params.notice ? NOTICES[params.notice] : undefined;
  const [email, setEmail] = useState(params.email ?? "");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const address = normalizeEmail(email);
    if (!looksLikeEmail(address)) return setEmailError("Enter the email you signed up with");
    if (!password) return setError(new Error("Enter your password"));
    setEmailError(null);
    setError(null);
    setBusy(true);
    try {
      await signIn(address, password);
    } catch (e) {
      if (e instanceof AuthError && e.code === "UserNotConfirmedException" && COGNITO) {
        // Signed up but never entered the email code: send a fresh one and go confirm.
        await resendCode(COGNITO, address).catch(() => {});
        setPendingSignUp(address, password);
        router.push({ pathname: "/confirm", params: { email: address } });
      } else {
        setError(e);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Budget"
      subtitle={notice ?? "Budget towards something, not saving for nothing."}
      edges={["top", "bottom"]}
      footer={
        <>
          <LinkButton title="Forgot your password?" onPress={() => router.push({ pathname: "/forgot-password", params: { email } })} />
          <LinkButton title="New here? Create an account" onPress={() => router.push("/sign-up")} />
        </>
      }
    >
      <Field
        label="Email"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setEmailError(null);
        }}
        error={emailError}
        keyboardType="email-address"
        maxLength={128}
        autoComplete="email"
        textContentType="username"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
      />
      <PasswordField
        label="Password"
        value={password}
        onChangeText={setPassword}
        autoComplete="current-password"
        textContentType="password"
        returnKeyType="go"
        onSubmitEditing={submit}
      />
      <ErrorText error={error} />
      <Button title="Sign in" loading={busy} onPress={submit} />
    </AuthLayout>
  );
}

// Local development against `pnpm dev`: any ID works and keeps its own data.
function DevSignIn() {
  const { signInDev } = useSession();
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const id = userId.trim();

  return (
    <AuthLayout title="Budget" subtitle="Budget towards something, not saving for nothing." edges={["top", "bottom"]}>
      <Field
        label="Dev user ID"
        value={userId}
        onChangeText={setUserId}
        placeholder="e.g. cavy"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="go"
        onSubmitEditing={() => id && signInDev(id)}
      />
      <Button
        title="Continue"
        disabled={!id}
        loading={busy}
        onPress={async () => {
          setBusy(true);
          await signInDev(id).finally(() => setBusy(false));
        }}
      />
      <Muted>Development sign-in for the local API. Any ID works and keeps its own data. Run `pnpm infra:mobile-env` to use real accounts.</Muted>
    </AuthLayout>
  );
}
