import { useState } from "react";
import { Alert, View } from "react-native";
import { AuthError } from "@/lib/cognito/client";
import { AUTH_MODE } from "@/lib/config";
import { exportMyData } from "@/lib/exportData";
import { useSession } from "@/lib/session";
import { Button, Card, ErrorText, LinkButton, Muted, PasswordField, Screen } from "@/ui/components";
import { space } from "@/ui/theme";

const DELETED = [
  "Your profile and settings",
  "All income, expenses and categories",
  "Your goals, with every contribution and withdrawal",
  "Your emergency fund history",
  "Any WhatsApp messages waiting to be sent",
];

export default function DeleteAccount() {
  const { deleteAccount, userLabel } = useSession();
  const needsPassword = AUTH_MODE === "cognito";
  const [password, setPassword] = useState("");
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  async function run() {
    setBusy(true);
    setError(null);
    try {
      await deleteAccount(needsPassword ? password : undefined);
      // Signed out now; the layout takes the user back to the sign-in screen.
    } catch (e) {
      if (e instanceof AuthError && e.code === "NotAuthorizedException") setPasswordError("That password isn't right");
      else setError(e);
      setBusy(false);
    }
  }

  function confirm() {
    if (needsPassword && !password) return setPasswordError("Enter your password to confirm it's you");
    setPasswordError(null);
    Alert.alert("Delete your account?", "Everything is deleted straight away and can't be recovered.", [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: run },
    ]);
  }

  return (
    <Screen>
      <Card title="What gets deleted">
        <View style={{ gap: space.sm }}>
          {DELETED.map((item) => (
            <Muted key={item}>• {item}</Muted>
          ))}
        </View>
        <Muted>
          {needsPassword
            ? `Your sign-in (${userLabel}) is deleted too, so you'd need to sign up again to come back.`
            : "This can't be undone."}
        </Muted>
        <LinkButton
          title={exporting ? "Preparing your file…" : "Export my data first"}
          onPress={async () => {
            if (exporting) return;
            setExporting(true);
            await exportMyData().catch(setError);
            setExporting(false);
          }}
        />
      </Card>
      <Card title="Confirm">
        {needsPassword && (
          <PasswordField
            label="Password"
            value={password}
            onChangeText={(v) => {
              setPassword(v);
              setPasswordError(null);
            }}
            error={passwordError}
            autoComplete="current-password"
            textContentType="password"
            returnKeyType="done"
          />
        )}
        <ErrorText error={error} />
        <Button title="Delete my account" variant="danger" loading={busy} onPress={confirm} />
      </Card>
    </Screen>
  );
}
