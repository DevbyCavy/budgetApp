import type { TextStyle } from "react-native";

/**
 * "Calm monochrome + green" (chosen 2026-12-01; see design-system/budget/MASTER.md).
 *
 * Black ink is the primary colour: buttons, selected chips, active tab. Green means only two
 * things, money coming in and progress, so it keeps its meaning. Everything sits on a cool
 * off-white with white, hairline-bordered cards.
 */
export const colors = {
  background: "#F7F8F7",
  card: "#FFFFFF",
  text: "#111413",
  muted: "#6B7270",
  /** Hairlines: card borders, dividers, input borders. */
  border: "#E6E9E7",
  /** Empty part of progress bars, input fills. */
  track: "#EDF0EE",

  /** Primary actions and selection: black ink. */
  primary: "#111413",
  onPrimary: "#FFFFFF",
  /** Secondary buttons, pressed rows, icon circles. */
  primarySoft: "#EEF1EF",

  /** Money in and progress. Never used for decoration. */
  positive: "#1F8A5B",
  positiveSoft: "#E3F3EA",

  danger: "#C0362C",
  dangerSoft: "#FBEAE8",
  warning: "#8A5A00",
  warningSoft: "#FFF3D6",
};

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
