import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { styles } from "./components";
import { colors, space } from "./theme";

/** The frame for the signed-out screens: a title, a short line under it, then the form. */
export function AuthLayout({
  title,
  subtitle,
  children,
  footer,
  edges = ["bottom"],
}: {
  title: string;
  subtitle?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  /** Screens without a header also need the top safe area. */
  edges?: ("top" | "bottom")[];
}) {
  return (
    <SafeAreaView style={styles.screen} edges={edges}>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: space.xl, gap: space.xl, justifyContent: "center" }}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <View style={{ gap: space.sm }}>
            <Text style={[styles.heading, { fontSize: 30 }]} accessibilityRole="header">
              {title}
            </Text>
            {subtitle ? <Text style={{ fontSize: 16, lineHeight: 22, color: colors.muted }}>{subtitle}</Text> : null}
          </View>
          <View style={{ gap: space.lg }}>{children}</View>
          {footer ? <View style={{ alignItems: "center", gap: space.md }}>{footer}</View> : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
