import type { IconName } from "./components";
import type { Tint } from "./theme";

export interface IconSpec {
  icon: IconName;
  tint: Tint;
}

/** An icon for where income came from. Income is always green: money in. */
export const SOURCE_ICONS: Record<"salary" | "incentive" | "side_deal" | "other", IconSpec> = {
  salary: { icon: "briefcase-outline", tint: "green" },
  incentive: { icon: "trophy-outline", tint: "green" },
  side_deal: { icon: "construct-outline", tint: "green" },
  other: { icon: "cash-outline", tint: "green" },
};

/**
 * An icon and tint for a spending category, guessed from its name (categories are free text).
 * Each kind of spending gets its own colour so a list reads at a glance; anything unrecognised
 * gets a neutral receipt.
 */
export function categoryIcon(name: string): IconSpec {
  const n = name.toLowerCase();
  if (/rent|house|home|accommodation/.test(n)) return { icon: "home-outline", tint: "indigo" };
  if (/food|grocer|meal|lunch|eat/.test(n)) return { icon: "cart-outline", tint: "orange" };
  if (/transport|taxi|bus|kombi|fuel|petrol|car/.test(n)) return { icon: "bus-outline", tint: "blue" };
  if (/airtime|data|phone|internet|wifi/.test(n)) return { icon: "phone-portrait-outline", tint: "purple" };
  if (/electric|zesa|power|water|utilit|bill/.test(n)) return { icon: "flash-outline", tint: "amber" };
  if (/school|fees|educat|book/.test(n)) return { icon: "school-outline", tint: "teal" };
  if (/health|doctor|medic|pharm|clinic/.test(n)) return { icon: "medkit-outline", tint: "pink" };
  if (/church|tithe|gift|donat/.test(n)) return { icon: "gift-outline", tint: "pink" };
  if (/cloth|shoe/.test(n)) return { icon: "shirt-outline", tint: "purple" };
  if (/fun|entertain|movie|outing/.test(n)) return { icon: "happy-outline", tint: "amber" };
  return { icon: "receipt-outline", tint: "slate" };
}
