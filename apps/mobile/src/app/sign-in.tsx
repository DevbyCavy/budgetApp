import { useState } from "react";
import { Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useSession } from "@/lib/session";
import { Button, Field, Muted, styles } from "@/ui/components";
import { colors, space } from "@/ui/theme";

// Temporary: real sign-up and sign-in arrive with Cognito in the AWS phase.
export default function SignIn() {
  const { signIn } = useSession();
  const [userId, setUserId] = useState("");
  const [busy, setBusy] = useState(false);
  const id = userId.trim();

  return (
    <SafeAreaView style={[styles.screen, { padding: space.xl, justifyContent: "center", gap: space.xl }]}>
      <View style={{ gap: space.sm }}>
        <Text style={[styles.heading, { fontSize: 34 }]}>Budget</Text>
        <Text style={{ fontSize: 17, color: colors.muted }}>Budget towards something, not saving for nothing.</Text>
      </View>
      <View style={{ gap: space.lg }}>
        <Field
          label="Dev user ID"
          value={userId}
          onChangeText={setUserId}
          placeholder="e.g. cavy"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="go"
          onSubmitEditing={() => id && signIn(id)}
        />
        <Button
          title="Continue"
          disabled={!id}
          loading={busy}
          onPress={async () => {
            setBusy(true);
            await signIn(id).finally(() => setBusy(false));
          }}
        />
        <Muted>Development sign-in. Any ID works and keeps its own data; real accounts come with Cognito.</Muted>
      </View>
    </SafeAreaView>
  );
}
