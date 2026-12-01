import type { TextStyle } from "react-native";

/**
 * "Fresh green" (2026-12-01, moved on from "calm monochrome + green" after a reference the user
 * liked; see design-system/budget/MASTER.md).
 *
 * Deep green is the brand: buttons, selected chips, the active tab, and the gradient balance
 * card. Categories get their own soft tints so a list reads at a glance. Cards stay white with
 * hairline borders on a cool off-white.
 */
export const colors = {
  background: "#F4F7F5",
  card: "#FFFFFF",
  text: "#0F1A15",
  muted: "#66716C",
  /** Hairlines: card borders, dividers, input borders. */
  border: "#E3E9E5",
  /** Empty part of progress bars, input fills. */
  track: "#E8EEEA",

  /** Primary actions and selection: deep green. */
  primary: "#0E6B4C",
  onPrimary: "#FFFFFF",
  /** Secondary buttons, pressed rows, neutral icon circles: a pale green tint. */
  primarySoft: "#E5F1EB",

  /** Money in and progress. */
  positive: "#16865A",
  positiveSoft: "#DFF3E8",

  danger: "#C0362C",
  dangerSoft: "#FBEAE8",
  warning: "#8A5A00",
  warningSoft: "#FFF3D6",
};

/** The balance card: a deep green gradient, top-left to bottom-right, with white text on it. */
export const gradient = {
  balance: ["#0B5E43", "#0F7A56"] as const,
  /** Text and controls on the gradient. */
  onGradient: "#FFFFFF",
  /** 88% white: still 4.5:1 on the gradient's lighter end, for small labels. */
  onGradientMuted: "rgba(255,255,255,0.88)",
  /** Round buttons on the gradient (e.g. Convert). */
  chip: "rgba(255,255,255,0.18)",
};

/**
 * Soft tints for category and kind icons: a pale background with a stronger foreground. Picked
 * so the foreground keeps 4.5:1 contrast on its background.
 */
export const tints = {
  green: { bg: "#DFF3E8", fg: "#137A52" },
  indigo: { bg: "#E6E8FB", fg: "#3F49B8" },
  orange: { bg: "#FDEBDD", fg: "#A0470C" },
  blue: { bg: "#E0EEFB", fg: "#1D62A8" },
  purple: { bg: "#EFE6FA", fg: "#7140B0" },
  amber: { bg: "#FCF1D8", fg: "#8A5A00" },
  teal: { bg: "#DDF2F1", fg: "#16736E" },
  pink: { bg: "#FBE5EE", fg: "#A8325F" },
  slate: { bg: "#E9EDEB", fg: "#4A5550" },
} as const;
export type Tint = keyof typeof tints;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };

/** Cards 20, controls 14, small chips/tags 10, pills fully round. */
export const radius = { sm: 10, md: 14, lg: 20, pill: 999 };

/** Every amount uses tabular figures so columns of money line up. */
const tabular: TextStyle = { fontVariant: ["tabular-nums"] };

/** Type scale: system font (SF Pro on iPhone), tightened tracking at large sizes. */
export const type = {
  display: { fontSize: 40, lineHeight: 46, fontWeight: "700", letterSpacing: -1, color: colors.text, ...tabular },
  title: { fontSize: 28, lineHeight: 34, fontWeight: "700", letterSpacing: -0.5, color: colors.text },
  heading: { fontSize: 20, lineHeight: 26, fontWeight: "600", letterSpacing: -0.2, color: colors.text },
  body: { fontSize: 16, lineHeight: 22, color: colors.text },
  bodyStrong: { fontSize: 16, lineHeight: 22, fontWeight: "600", color: colors.text },
  label: { fontSize: 14, lineHeight: 20, fontWeight: "500", color: colors.text },
  caption: { fontSize: 13, lineHeight: 18, color: colors.muted },
  overline: { fontSize: 12, lineHeight: 16, fontWeight: "600", letterSpacing: 0.6, textTransform: "uppercase", color: colors.muted },
  amount: { fontSize: 16, lineHeight: 22, fontWeight: "600", color: colors.text, ...tabular },
} satisfies Record<string, TextStyle>;

/** Press feedback (Reanimated CSS transition): strong ease-out, ~120ms. */
export const press = { scale: 0.97, duration: 120, easing: "cubic-bezier(0.23, 1, 0.32, 1)" } as const;
