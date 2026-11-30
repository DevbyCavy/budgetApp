import { useEffect, useState } from "react";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { AuthError, confirmSignUp, resendCode } from "@/lib/cognito/client";
import { takePendingPassword } from "@/lib/cognito/pending";
import { COGNITO } from "@/lib/config";
import { useSession } from "@/lib/session";
import { AuthLayout } from "@/ui/AuthLayout";
import { Button, ErrorText, Field, LinkButton, Muted } from "@/ui/components";

const RESEND_WAIT_S = 30;

export default function Confirm() {
  const { email = "" } = useLocalSearchParams<{ email: string }>();
  const { signIn } = useSession();
  const [code, setCode] = useState("");
  const [codeError, setCodeError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [wait, setWait] = useState(RESEND_WAIT_S);
  const [resent, setResent] = useState(false);

  // Count down to when "Send a new code" is allowed again.
  useEffect(() => {
    if (wait <= 0) return;
    const t = setTimeout(() => setWait((w) => w - 1), 1000);
    return () => clearTimeout(t);
  }, [wait]);

  // Opened without an email (e.g. from a bare link): nothing to confirm.
  if (!email) return <Redirect href="/sign-in" />;

  async function submit(value = code) {
    if (!/^\d{6}$/.test(value)) return setCodeError("Enter the 6-digit code from the email");
    if (!COGNITO) return;
    setCodeError(null);
    setError(null);
    setBusy(true);
    try {
      await confirmSignUp(COGNITO, email, value);
    } catch (e) {
      if (e instanceof AuthError && (e.code === "CodeMismatchException" || e.code === "ExpiredCodeException")) setCodeError(e.message);
      else setError(e);
      setBusy(false);
      return;
    }
    // Confirmed. Sign straight in if we still have the password from the sign-up screen; the
    // layout then moves on to profile setup. Otherwise (or if that fails) sign in by hand.
    const password = takePendingPassword(email);
    const signedIn = password ? await signIn(email, password).then(() => true, () => false) : false;
    if (!signedIn) {
      router.replace({ pathname: "/sign-in", params: { email, notice: "confirmed" } });
    }
  }

  async function resend() {
    if (!COGNITO) return;
    setError(null);
    try {
      await resendCode(COGNITO, email);
      setResent(true);
      setWait(RESEND_WAIT_S);
    } catch (e) {
      setError(e);
    }
  }

  return (
    <AuthLayout
      title="Check your email"
      subtitle={`We sent a 6-digit code to ${email}.`}
      footer={
        wait > 0 ? (
          <Muted>{resent ? `Sent. You can ask for another in ${wait}s.` : `Didn't get it? You can ask for another in ${wait}s.`}</Muted>
        ) : (
          <LinkButton title="Send a new code" onPress={resend} />
        )
      }
    >
      <Field
        label="Code"
        value={code}
        onChangeText={(v) => {
          const digits = v.replace(/\D/g, "").slice(0, 6);
          setCode(digits);
          setCodeError(null);
          // Submit as soon as the sixth digit lands (typed, pasted or autofilled from Mail).
          if (digits.length === 6 && !busy) submit(digits);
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
      <ErrorText error={error} />
      <Button title="Confirm" loading={busy} onPress={() => submit()} />
    </AuthLayout>
  );
}
