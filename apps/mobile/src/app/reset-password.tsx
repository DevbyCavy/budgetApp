import { useState } from "react";
import { View } from "react-native";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { AuthError, confirmForgotPassword, PASSWORD_RULES } from "@/lib/cognito/client";
import { COGNITO } from "@/lib/config";
import { useSession } from "@/lib/session";
import { AuthLayout } from "@/ui/AuthLayout";
import { Button, Check, ErrorText, Field, PasswordField } from "@/ui/components";
import { space } from "@/ui/theme";

export default function ResetPassword() {
  const { email = "" } = useLocalSearchParams<{ email: string }>();
  const { signIn } = useSession();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const allMet = PASSWORD_RULES.every((r) => r.test(password));

  if (!email) return <Redirect href="/forgot-password" />;

  async function submit() {
    if (!/^\d{6}$/.test(code)) return setCodeError("Enter the 6-digit code from the email");
    if (!allMet) return setError(new Error("Your new password doesn't meet all the rules yet"));
    if (!COGNITO) return;
    setCodeError(null);
    setError(null);
    setBusy(true);
    try {
      await confirmForgotPassword(COGNITO, email, code, password);
    } catch (e) {
      if (e instanceof AuthError && (e.code === "CodeMismatchException" || e.code === "ExpiredCodeException")) setCodeError(e.message);
      else setError(e);
      setBusy(false);
      return;
    }
    // The new password is set; sign in with it rather than asking for it again.
    const signedIn = await signIn(email, password).then(() => true, () => false);
    if (!signedIn) {
      router.replace({ pathname: "/sign-in", params: { email, notice: "reset" } });
    }
  }

  return (
    <AuthLayout title="Set a new password" subtitle={`Enter the code we sent to ${email}, then choose a new password.`}>
      <Field
        label="Code"
        value={code}
        onChangeText={(v) => {
          setCode(v.replace(/\D/g, "").slice(0, 6));
          setCodeError(null);
        }}
        error={codeError}
        keyboardType="number-pad"
        autoComplete="one-time-code"
        textContentType="oneTimeCode"
        maxLength={6}
        autoFocus
        // Six wide-spaced digits must fit on an iPhone SE even with large text.
        maxFontSizeMultiplier={1.5}
        style={{ fontSize: 24, letterSpacing: 8, fontVariant: ["tabular-nums"] }}
      />
      <View style={{ gap: space.sm }}>
        <PasswordField
          label="New password"
          value={password}
          onChangeText={setPassword}
          autoComplete="new-password"
          textContentType="newPassword"
          passwordRules="minlength: 10; required: lower; required: upper; required: digit;"
          returnKeyType="go"
          onSubmitEditing={submit}
        />
        {PASSWORD_RULES.map((r) => (
          <Check key={r.label} label={r.label} met={r.test(password)} />
        ))}
      </View>
      <ErrorText error={error} />
      <Button title="Set password and sign in" loading={busy} onPress={submit} />
    </AuthLayout>
  );
}
