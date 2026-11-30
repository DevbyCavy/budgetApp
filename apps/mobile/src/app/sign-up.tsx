import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { AuthError, PASSWORD_RULES, signUp } from "@/lib/cognito/client";
import { looksLikeEmail, normalizeEmail, setPendingSignUp } from "@/lib/cognito/pending";
import { COGNITO } from "@/lib/config";
import { AuthLayout } from "@/ui/AuthLayout";
import { Button, Check, ErrorText, Field, LinkButton, PasswordField } from "@/ui/components";
import { space } from "@/ui/theme";

export default function SignUp() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const allMet = PASSWORD_RULES.every((r) => r.test(password));

  async function submit() {
    const address = normalizeEmail(email);
    if (!looksLikeEmail(address)) return setEmailError("Enter an email address, like name@example.com");
    if (!allMet) return setError(new Error("Your password doesn't meet all the rules yet"));
    if (!COGNITO) return;
    setError(null);
    setBusy(true);
    try {
      await signUp(COGNITO, address, password);
      setPendingSignUp(address, password);
      router.push({ pathname: "/confirm", params: { email: address } });
    } catch (e) {
      if (e instanceof AuthError && e.code === "UsernameExistsException") setEmailError(e.message);
      else setError(e);
    } finally {
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Create your account"
      subtitle="We'll email you a code to confirm it's you."
      footer={<LinkButton title="Already have an account? Sign in" onPress={() => router.back()} />}
    >
      <Field
        label="Email"
        value={email}
        onChangeText={(v) => {
          setEmail(v);
          setEmailError(null);
        }}
        onBlur={() => email && !looksLikeEmail(normalizeEmail(email)) && setEmailError("Enter an email address, like name@example.com")}
        error={emailError}
        keyboardType="email-address"
        maxLength={128}
        autoComplete="email"
        textContentType="username"
        autoCapitalize="none"
        autoCorrect={false}
        returnKeyType="next"
      />
      <View style={{ gap: space.sm }}>
        <PasswordField
          label="Password"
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
      <Button title="Create account" loading={busy} onPress={submit} />
    </AuthLayout>
  );
}
