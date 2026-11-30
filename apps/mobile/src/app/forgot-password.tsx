import { useState } from "react";
import { router, useLocalSearchParams } from "expo-router";
import { forgotPassword } from "@/lib/cognito/client";
import { looksLikeEmail, normalizeEmail } from "@/lib/cognito/pending";
import { COGNITO } from "@/lib/config";
import { AuthLayout } from "@/ui/AuthLayout";
import { Button, ErrorText, Field } from "@/ui/components";

export default function ForgotPassword() {
  const params = useLocalSearchParams<{ email?: string }>();
  const [email, setEmail] = useState(params.email ?? "");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const address = normalizeEmail(email);
    if (!looksLikeEmail(address)) return setEmailError("Enter the email you signed up with");
    if (!COGNITO) return;
    setError(null);
    setBusy(true);
    try {
      await forgotPassword(COGNITO, address);
      router.push({ pathname: "/reset-password", params: { email: address } });
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Reset your password" subtitle="We'll email you a code to set a new one.">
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
        autoFocus={!email}
        returnKeyType="send"
        onSubmitEditing={submit}
      />
      <ErrorText error={error} />
      <Button title="Send code" loading={busy} onPress={submit} />
    </AuthLayout>
  );
}
