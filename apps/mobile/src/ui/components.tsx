import { useState, type ReactNode } from "react";
import { Ionicons } from "@expo/vector-icons";
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  type TextInputProps,
} from "react-native";
import { colors, radius, space } from "./theme";

export function Screen({
  children,
  refreshing,
  onRefresh,
}: {
  children: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
}) {
  return (
    <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <ScrollView
        style={styles.screen}
        contentContainerStyle={styles.screenContent}
        keyboardShouldPersistTaps="handled"
        contentInsetAdjustmentBehavior="automatic"
        refreshControl={onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} /> : undefined}
      >
        {children}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

export function Card({ children, title, action }: { children: ReactNode; title?: string; action?: ReactNode }) {
  return (
    <View style={styles.card}>
      {(title || action) && (
        <View style={styles.cardHeader}>
          {title ? <Text style={styles.cardTitle}>{title}</Text> : <View />}
          {action}
        </View>
      )}
      {children}
    </View>
  );
}

export function Button({
  title,
  onPress,
  variant = "primary",
  loading,
  disabled,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
  disabled?: boolean;
}) {
  const off = disabled || loading;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={off}
      style={({ pressed }) => [
        styles.button,
        variant === "primary" && styles.buttonPrimary,
        variant === "secondary" && styles.buttonSecondary,
        variant === "danger" && styles.buttonDanger,
        (pressed || off) && { opacity: 0.6 },
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? "#fff" : colors.primary} />
      ) : (
        <Text style={[styles.buttonText, variant !== "primary" && { color: variant === "danger" ? colors.danger : colors.primary }]}>
          {title}
        </Text>
      )}
    </Pressable>
  );
}

export function LinkButton({ title, onPress }: { title: string; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={8}>
      <Text style={styles.link}>{title}</Text>
    </Pressable>
  );
}

export function Field({
  label,
  hint,
  error,
  accessory,
  style,
  ...props
}: TextInputProps & { label: string; hint?: string; error?: string | null; accessory?: ReactNode }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          placeholderTextColor={colors.muted}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          {...props}
          style={[styles.input, !!accessory && { paddingRight: 52 }, !!error && { borderColor: colors.danger }, style]}
        />
        {accessory ? <View style={styles.inputAccessory}>{accessory}</View> : null}
      </View>
      {error ? (
        <Text style={styles.fieldError} accessibilityLiveRegion="polite">
          {error}
        </Text>
      ) : hint ? (
        <Text style={styles.hint}>{hint}</Text>
      ) : null}
    </View>
  );
}

/** A password field with a show/hide toggle. Paste and password managers both work. */
export function PasswordField(props: TextInputProps & { label: string; hint?: string; error?: string | null }) {
  const [visible, setVisible] = useState(false);
  return (
    <Field
      secureTextEntry={!visible}
      autoCapitalize="none"
      autoCorrect={false}
      spellCheck={false}
      {...props}
      accessory={
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={visible ? "Hide password" : "Show password"}
          onPress={() => setVisible((v) => !v)}
          hitSlop={8}
          style={styles.iconButton}
        >
          <Ionicons name={visible ? "eye-off-outline" : "eye-outline"} size={22} color={colors.muted} />
        </Pressable>
      }
    />
  );
}

/** A checklist row: muted while unmet, green with a tick once met. */
export function Check({ met, label }: { met: boolean; label: string }) {
  return (
    <View style={styles.check} accessible accessibilityLabel={`${label}${met ? ", done" : ""}`}>
      <Ionicons
        name={met ? "checkmark-circle" : "ellipse-outline"}
        size={18}
        color={met ? colors.primary : colors.muted}
      />
      <Text style={[styles.hint, met && { color: colors.primary }]}>{label}</Text>
    </View>
  );
}

/** A large amount input, the focus of the income and expense screens. */
export function AmountInput({ value, onChangeText, prefix }: { value: string; onChangeText: (v: string) => void; prefix: string }) {
  return (
    <View style={styles.amountRow}>
      <Text style={styles.amountPrefix}>{prefix}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType="decimal-pad"
        placeholder="0.00"
        placeholderTextColor={colors.border}
        style={styles.amountInput}
        autoFocus
        accessibilityLabel="Amount"
      />
    </View>
  );
}

export function Chips<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label?: string;
  options: { value: T; label: string }[];
  value: T | null;
  onChange: (v: T) => void;
}) {
  return (
    <View style={styles.field}>
      {label ? <Text style={styles.label}>{label}</Text> : null}
      <View style={styles.chips}>
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={String(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(o.value)}
              style={[styles.chip, selected && styles.chipSelected]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

export function ProgressBar({ pct, tone = "primary" }: { pct: number; tone?: "primary" | "warning" }) {
  return (
    <View style={styles.track} accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: pct }}>
      <View
        style={[styles.fill, { width: `${Math.max(0, Math.min(100, pct))}%` }, tone === "warning" && { backgroundColor: colors.warning }]}
      />
    </View>
  );
}

export function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <View style={styles.row}>
      <Text style={[styles.rowLabel, strong && styles.strong]}>{label}</Text>
      <Text style={[styles.rowValue, strong && styles.strong]}>{value}</Text>
    </View>
  );
}

export function ErrorText({ error }: { error: unknown }) {
  if (!error) return null;
  const message = error instanceof Error ? error.message : String(error);
  return (
    <View style={styles.error} accessibilityRole="alert">
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Heading({ children }: { children: ReactNode }) {
  return <Text style={styles.heading}>{children}</Text>;
}

export function Tag({ children, tone = "primary" }: { children: ReactNode; tone?: "primary" | "warning" | "muted" }) {
  const bg = tone === "primary" ? colors.primarySoft : tone === "warning" ? colors.warningSoft : colors.background;
  const fg = tone === "primary" ? colors.primary : tone === "warning" ? colors.warning : colors.muted;
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Text style={[styles.tagText, { color: fg }]}>{children}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: space.lg, gap: space.lg, paddingBottom: space.xl * 2 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background, padding: space.xl },
  card: { backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, gap: space.md },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  cardTitle: { fontSize: 13, fontWeight: "600", color: colors.muted, textTransform: "uppercase", letterSpacing: 0.5 },
  button: { minHeight: 50, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonSecondary: { backgroundColor: colors.primarySoft },
  buttonDanger: { backgroundColor: colors.dangerSoft },
  buttonText: { color: "#fff", fontSize: 16, fontWeight: "600" },
  link: { color: colors.primary, fontSize: 15, fontWeight: "600" },
  field: { gap: space.xs },
  label: { fontSize: 14, fontWeight: "500", color: colors.text },
  hint: { fontSize: 13, color: colors.muted },
  fieldError: { fontSize: 13, color: colors.danger },
  inputAccessory: { position: "absolute", right: 0, top: 0, bottom: 0, justifyContent: "center" },
  iconButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  check: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: space.md,
    fontSize: 16,
    color: colors.text,
  },
  amountRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: space.lg },
  amountPrefix: { fontSize: 32, fontWeight: "600", color: colors.muted, marginRight: space.xs },
  amountInput: { fontSize: 48, fontWeight: "700", color: colors.text, minWidth: 120, fontVariant: ["tabular-nums"] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    paddingHorizontal: space.md,
    paddingVertical: space.sm,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipText: { fontSize: 15, color: colors.text },
  chipTextSelected: { color: "#fff", fontWeight: "600" },
  track: { height: 8, borderRadius: 4, backgroundColor: colors.background, overflow: "hidden" },
  fill: { height: 8, borderRadius: 4, backgroundColor: colors.primary },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space.md },
  rowLabel: { fontSize: 15, color: colors.muted, flexShrink: 1 },
  rowValue: { fontSize: 15, color: colors.text, fontVariant: ["tabular-nums"], flexShrink: 1, textAlign: "right" },
  strong: { fontWeight: "700", color: colors.text },
  error: { backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: space.md },
  errorText: { color: colors.danger, fontSize: 14 },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  heading: { fontSize: 28, fontWeight: "700", color: colors.text },
  tag: { paddingHorizontal: space.sm, paddingVertical: 2, borderRadius: radius.sm, alignSelf: "flex-start" },
  tagText: { fontSize: 12, fontWeight: "600" },
  big: { fontSize: 30, fontWeight: "700", color: colors.text, fontVariant: ["tabular-nums"] },
  title: { fontSize: 17, fontWeight: "600", color: colors.text },
});
