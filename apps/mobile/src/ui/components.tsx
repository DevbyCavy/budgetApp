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
  useWindowDimensions,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { colors, gradient, press, radius, space, tints, type, type Tint } from "./theme";

/** Strong ease-out (the same curve as theme.press.easing), for press feedback. */
const PRESS_EASING = Easing.bezier(0.23, 1, 0.32, 1);

export type IconName = keyof typeof Ionicons.glyphMap;

/** Removes the browser's focus outline in the web preview (it has no meaning on a phone). */
const noWebOutline = Platform.OS === "web" ? ({ outlineStyle: "none" } as object) : null;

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

/**
 * Press feedback for anything tappable that isn't a list row: scales to 0.97 on press-in and back
 * on release, in ~120ms on the UI thread (a Reanimated shared value with withTiming). With Reduce
 * Motion on, it dims slightly instead of moving.
 */
export function PressableScale({
  onPress,
  disabled,
  style,
  children,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole = "button",
  accessibilityState,
  hitSlop,
}: {
  onPress: () => void;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  children: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  accessibilityRole?: "button" | "radio" | "link";
  accessibilityState?: { selected?: boolean; disabled?: boolean };
  hitSlop?: number;
}) {
  // A shared value animated on the UI thread: no React render per press.
  const reduced = useReducedMotion();
  const progress = useSharedValue(0);
  const animatedStyle = useAnimatedStyle(() =>
    reduced ? { opacity: 1 - 0.15 * progress.get() } : { transform: [{ scale: 1 - (1 - press.scale) * progress.get() }] },
  );
  const to = (value: number) => progress.set(withTiming(value, { duration: press.duration, easing: PRESS_EASING }));
  return (
    <Pressable
      onPress={onPress}
      onPressIn={() => !disabled && to(1)}
      onPressOut={() => to(0)}
      disabled={disabled}
      accessibilityRole={accessibilityRole}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: !!disabled, ...accessibilityState }}
      hitSlop={hitSlop}
      pressRetentionOffset={12}
    >
      <Animated.View style={[style, animatedStyle]}>
        {children}
      </Animated.View>
    </Pressable>
  );
}

export function Card({
  children,
  title,
  action,
  style,
}: {
  children: ReactNode;
  title?: string;
  action?: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  return (
    <View style={[styles.card, style]}>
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
  icon,
}: {
  title: string;
  onPress: () => void;
  variant?: "primary" | "secondary" | "danger";
  loading?: boolean;
  disabled?: boolean;
  icon?: IconName;
}) {
  const off = disabled || loading;
  const fg = off && variant === "primary" ? colors.onPrimary : variant === "primary" ? colors.onPrimary : variant === "danger" ? colors.danger : colors.text;
  return (
    <PressableScale
      onPress={onPress}
      disabled={off}
      accessibilityState={{ disabled: !!off }}
      style={[
        styles.button,
        variant === "primary" && styles.buttonPrimary,
        variant === "secondary" && styles.buttonSecondary,
        variant === "danger" && styles.buttonDanger,
        // Disabled looks disabled (a flat muted fill), never like a pressed button.
        disabled && !loading && (variant === "primary" ? styles.buttonPrimaryDisabled : styles.buttonSoftDisabled),
      ]}
    >
      {loading ? (
        <ActivityIndicator color={variant === "primary" ? colors.onPrimary : colors.text} />
      ) : (
        <View style={styles.buttonInner}>
          {icon ? <Ionicons name={icon} size={18} color={disabled && variant !== "primary" ? colors.muted : fg} /> : null}
          <Text style={[styles.buttonText, { color: disabled && variant !== "primary" ? colors.muted : fg }]}>{title}</Text>
        </View>
      )}
    </PressableScale>
  );
}

export function LinkButton({ title, onPress, tone = "text" }: { title: string; onPress: () => void; tone?: "text" | "danger" }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} hitSlop={12} style={({ pressed }) => pressed && { opacity: 0.5 }}>
      <Text style={[styles.link, tone === "danger" && { color: colors.danger }]}>{title}</Text>
    </Pressable>
  );
}

/** A round icon button (e.g. "Convert" on the balance card), 44pt to tap. */
export function IconButton({
  icon,
  label,
  onPress,
  onDark,
}: {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** On the green gradient card: white icon on a translucent white circle. */
  onDark?: boolean;
}) {
  return (
    <PressableScale
      onPress={onPress}
      accessibilityLabel={label}
      style={[styles.iconButtonRound, onDark && { backgroundColor: gradient.chip }]}
      hitSlop={4}
    >
      <Ionicons name={icon} size={20} color={onDark ? gradient.onGradient : colors.text} />
    </PressableScale>
  );
}

/**
 * An icon in a soft circle: what kind of thing a row is (income, rent, a goal...). `tint` picks a
 * category colour from theme.tints; `tone` is the semantic shorthand used elsewhere.
 */
export function IconCircle({
  icon,
  tone = "neutral",
  tint,
  size = 40,
}: {
  icon: IconName;
  tone?: "neutral" | "positive" | "warning" | "danger";
  tint?: Tint;
  size?: number;
}) {
  const byTone =
    tone === "positive"
      ? { bg: colors.positiveSoft, fg: colors.positive }
      : tone === "warning"
        ? { bg: colors.warningSoft, fg: colors.warning }
        : tone === "danger"
          ? { bg: colors.dangerSoft, fg: colors.danger }
          : { bg: colors.primarySoft, fg: colors.primary };
  const { bg, fg } = tint ? tints[tint] : byTone;
  return (
    <View style={[styles.iconCircle, { width: size, height: size, borderRadius: size / 2, backgroundColor: bg }]} accessibilityElementsHidden importantForAccessibility="no">
      <Ionicons name={icon} size={Math.round(size * 0.5)} color={fg} />
    </View>
  );
}

/** A label above a group of cards or rows, with an optional action on the right. */
export function SectionHeader({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.cardTitle} accessibilityRole="header">
        {title}
      </Text>
      {action}
    </View>
  );
}

/**
 * One line in a list: icon, title, detail, and a value on the right. Tappable rows tint while
 * pressed (no scale: lists are tapped often, so the feedback stays quiet) and show a chevron.
 */
export function ListRow({
  icon,
  iconTone,
  iconTint,
  title,
  subtitle,
  value,
  valueTone = "text",
  onPress,
  accessibilityHint,
}: {
  icon?: IconName;
  iconTone?: "neutral" | "positive" | "warning" | "danger";
  iconTint?: Tint;
  title: string;
  subtitle?: string;
  value?: string;
  valueTone?: "text" | "positive" | "muted" | "warning";
  onPress?: () => void;
  accessibilityHint?: string;
}) {
  const valueColor = valueTone === "positive" ? colors.positive : valueTone === "muted" ? colors.muted : valueTone === "warning" ? colors.warning : colors.text;
  // On small phones (iPhone SE width) a ZiG amount beside the text leaves the text a sliver, so
  // the amount moves under the title instead.
  const compact = useWindowDimensions().width < 360;
  const amount = value ? (
    <Text style={[type.amount, { color: valueColor, flexShrink: 0 }]} numberOfLines={1}>
      {value}
    </Text>
  ) : null;
  const content = (
    <>
      {icon ? <IconCircle icon={icon} tone={iconTone} tint={iconTint} /> : null}
      {/* Up to two lines each: a long note or goal name must stay readable. */}
      <View style={styles.listRowText}>
        <Text style={type.body} numberOfLines={2}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={type.caption} numberOfLines={2}>
            {subtitle}
          </Text>
        ) : null}
        {compact ? amount : null}
      </View>
      {/* Amounts never shrink or truncate; the text column gives way instead. */}
      {compact ? null : amount}
      {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.muted} /> : null}
    </>
  );
  if (!onPress) {
    return (
      <View style={styles.listRow} accessible>
        {content}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.listRow, pressed && styles.listRowPressed]}
    >
      {content}
    </Pressable>
  );
}

/** A thin line between rows inside a card, inset to start after the icon. */
export function Divider({ inset = 52 }: { inset?: number }) {
  return <View style={[styles.divider, { marginLeft: inset }]} />;
}

export function Field({
  label,
  hint,
  error,
  accessory,
  style,
  ...props
}: TextInputProps & { label: string; hint?: string; error?: string | null; accessory?: ReactNode }) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <View>
        <TextInput
          placeholderTextColor={colors.muted}
          accessibilityLabel={label}
          accessibilityHint={error ?? hint}
          {...props}
          onFocus={(e) => {
            setFocused(true);
            props.onFocus?.(e);
          }}
          onBlur={(e) => {
            setFocused(false);
            props.onBlur?.(e);
          }}
          style={[
            styles.input,
            noWebOutline,
            focused && { borderColor: colors.text },
            !!accessory && { paddingRight: 52 },
            !!error && { borderColor: colors.danger },
            style,
          ]}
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
      <Ionicons name={met ? "checkmark-circle" : "ellipse-outline"} size={18} color={met ? colors.positive : colors.muted} />
      <Text style={[styles.hint, met && { color: colors.positive }]}>{label}</Text>
    </View>
  );
}

/** A large amount input, the focus of the money screens. */
export function AmountInput({ value, onChangeText, prefix }: { value: string; onChangeText: (v: string) => void; prefix: string }) {
  return (
    <View style={styles.amountRow}>
      <Text style={styles.amountPrefix}>{prefix}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType="decimal-pad"
        placeholder="0.00"
        placeholderTextColor="#C7CCC9"
        style={[styles.amountInput, noWebOutline]}
        autoFocus
        accessibilityLabel="Amount"
        maxFontSizeMultiplier={1.4}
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
      <View style={styles.chips} accessibilityRole="radiogroup">
        {options.map((o) => {
          const selected = o.value === value;
          return (
            <Pressable
              key={String(o.value)}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(o.value)}
              hitSlop={4}
              style={({ pressed }) => [styles.chip, selected && styles.chipSelected, pressed && !selected && styles.chipPressed]}
            >
              <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{o.label}</Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/**
 * When something happened: Today and Yesterday cover most entries in one tap; "Other date" opens
 * a field for anything older, showing the date back in words so a typo is easy to spot.
 */
export function DateChips({ value, onChange, today, yesterday, format }: {
  value: string;
  onChange: (iso: string) => void;
  today: string;
  yesterday: string;
  /** Formats a YYYY-MM-DD date for display, or returns null if it isn't one. */
  format: (iso: string) => string | null;
}) {
  const preset = value === today ? "today" : value === yesterday ? "yesterday" : "other";
  const [other, setOther] = useState(preset === "other");
  const selected = other ? "other" : preset;
  const pretty = format(value);
  return (
    <View style={styles.field}>
      <Chips
        label="When"
        options={[
          { value: "today", label: "Today" },
          { value: "yesterday", label: "Yesterday" },
          { value: "other", label: "Other date" },
        ]}
        value={selected}
        onChange={(v) => {
          setOther(v === "other");
          if (v === "today") onChange(today);
          if (v === "yesterday") onChange(yesterday);
        }}
      />
      {selected === "other" && (
        <Field
          label="Date"
          value={value}
          onChangeText={onChange}
          placeholder="YYYY-MM-DD"
          autoCorrect={false}
          keyboardType="numbers-and-punctuation"
          maxLength={10}
          hint={pretty ?? "Year, month and day, like 2026-11-25"}
          error={value.length === 10 && !pretty ? "That date doesn't exist" : null}
        />
      )}
    </View>
  );
}

/** Progress is green (it's money working for you); "warning" marks a goal that needs attention. */
export function ProgressBar({ pct, tone = "positive" }: { pct: number; tone?: "positive" | "warning" }) {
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
      <Ionicons name="alert-circle" size={18} color={colors.danger} />
      <Text style={styles.errorText}>{message}</Text>
    </View>
  );
}

export function Loading() {
  return (
    <View style={styles.center}>
      <ActivityIndicator color={colors.text} />
    </View>
  );
}

export function Muted({ children }: { children: ReactNode }) {
  return <Text style={styles.muted}>{children}</Text>;
}

export function Heading({ children }: { children: ReactNode }) {
  return (
    <Text style={styles.heading} accessibilityRole="header">
      {children}
    </Text>
  );
}

export function Tag({ children, tone = "positive" }: { children: ReactNode; tone?: "positive" | "warning" | "muted" }) {
  const bg = tone === "positive" ? colors.positiveSoft : tone === "warning" ? colors.warningSoft : colors.primarySoft;
  const fg = tone === "positive" ? colors.positive : tone === "warning" ? colors.warning : colors.muted;
  return (
    <View style={[styles.tag, { backgroundColor: bg }]}>
      <Text style={[styles.tagText, { color: fg }]}>{children}</Text>
    </View>
  );
}

export const styles = StyleSheet.create({
  flex: { flex: 1 },
  screen: { flex: 1, backgroundColor: colors.background },
  screenContent: { padding: space.lg, gap: space.lg, paddingBottom: space.xxl * 2 },
  center: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: colors.background, padding: space.xl },
  card: {
    backgroundColor: colors.card,
    borderRadius: radius.lg,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.border,
    padding: space.lg,
    gap: space.md,
  },
  cardHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", minHeight: 24 },
  cardTitle: { ...type.overline },
  sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: space.xs, marginBottom: -space.sm },
  button: { minHeight: 52, borderRadius: radius.md, alignItems: "center", justifyContent: "center", paddingHorizontal: space.lg },
  buttonInner: { flexDirection: "row", alignItems: "center", gap: space.sm },
  buttonPrimary: { backgroundColor: colors.primary },
  buttonPrimaryDisabled: { backgroundColor: "#C3C8C5" },
  buttonSecondary: { backgroundColor: colors.primarySoft },
  buttonSoftDisabled: { opacity: 0.6 },
  buttonDanger: { backgroundColor: colors.dangerSoft },
  buttonText: { fontSize: 16, fontWeight: "600" },
  link: { color: colors.text, fontSize: 15, fontWeight: "600" },
  iconButtonRound: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primarySoft,
    alignItems: "center",
    justifyContent: "center",
  },
  iconCircle: { alignItems: "center", justifyContent: "center", flexShrink: 0 },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: colors.primary,
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  avatarText: { color: colors.onPrimary, fontSize: 20, fontWeight: "700" },
  balanceCard: { borderRadius: radius.lg, padding: space.lg, paddingVertical: space.xl, gap: space.sm, overflow: "hidden" },
  listRow: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: space.md, minHeight: 56 },
  listRowPressed: { backgroundColor: colors.primarySoft, marginHorizontal: -space.sm, paddingHorizontal: space.sm, borderRadius: radius.md },
  listRowText: { flex: 1, minWidth: 0, gap: 2 },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  field: { gap: space.sm },
  label: { ...type.label },
  hint: { ...type.caption },
  fieldError: { fontSize: 13, lineHeight: 18, color: colors.danger },
  inputAccessory: { position: "absolute", right: 0, top: 0, bottom: 0, justifyContent: "center" },
  iconButton: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  check: { flexDirection: "row", alignItems: "flex-start", gap: space.sm },
  input: {
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: space.md,
    paddingVertical: 14,
    fontSize: 16,
    color: colors.text,
  },
  amountRow: { flexDirection: "row", alignItems: "center", justifyContent: "center", paddingVertical: space.xl },
  amountPrefix: { fontSize: 32, fontWeight: "600", color: colors.muted, marginRight: space.xs },
  amountInput: { fontSize: 52, fontWeight: "700", letterSpacing: -1, color: colors.text, minWidth: 140, fontVariant: ["tabular-nums"] },
  chips: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  chip: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: space.lg,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.card,
  },
  chipSelected: { backgroundColor: colors.primary, borderColor: colors.primary },
  chipPressed: { backgroundColor: colors.primarySoft },
  chipText: { fontSize: 15, color: colors.text },
  chipTextSelected: { color: colors.onPrimary, fontWeight: "600" },
  track: { height: 6, borderRadius: 3, backgroundColor: colors.track, overflow: "hidden" },
  fill: { height: 6, borderRadius: 3, backgroundColor: colors.positive },
  row: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", gap: space.md },
  rowLabel: { fontSize: 15, lineHeight: 20, color: colors.muted, flexShrink: 1 },
  rowValue: { fontSize: 15, lineHeight: 20, color: colors.text, fontVariant: ["tabular-nums"], flexShrink: 1, textAlign: "right" },
  strong: { fontWeight: "700", color: colors.text },
  error: { flexDirection: "row", gap: space.sm, alignItems: "flex-start", backgroundColor: colors.dangerSoft, borderRadius: radius.md, padding: space.md },
  errorText: { flex: 1, color: colors.danger, fontSize: 14, lineHeight: 20 },
  muted: { fontSize: 14, color: colors.muted, lineHeight: 20 },
  heading: { ...type.title },
  tag: { paddingHorizontal: space.sm, paddingVertical: 3, borderRadius: radius.sm, alignSelf: "flex-start" },
  tagText: { fontSize: 12, fontWeight: "600" },
  big: { ...type.display, fontSize: 32, lineHeight: 38 },
  title: { ...type.bodyStrong, fontSize: 17 },
});
