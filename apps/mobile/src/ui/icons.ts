import type { IconName } from "./components";

/** An icon for where income came from. */
export const SOURCE_ICONS: Record<"salary" | "incentive" | "side_deal" | "other", IconName> = {
  salary: "briefcase-outline",
  incentive: "trophy-outline",
  side_deal: "construct-outline",
  other: "cash-outline",
};

/**
 * An icon for a spending category, guessed from its name (categories are free text). Anything
 * unrecognised gets a receipt.
 */
export function categoryIcon(name: string): IconName {
  const n = name.toLowerCase();
  if (/rent|house|home|accommodation/.test(n)) return "home-outline";
  if (/food|grocer|meal|lunch|eat/.test(n)) return "cart-outline";
  if (/transport|taxi|bus|kombi|fuel|petrol|car/.test(n)) return "bus-outline";
  if (/airtime|data|phone|internet|wifi/.test(n)) return "phone-portrait-outline";
  if (/electric|zesa|power|water|utilit|bill/.test(n)) return "flash-outline";
  if (/school|fees|educat|book/.test(n)) return "school-outline";
  if (/health|doctor|medic|pharm|clinic/.test(n)) return "medkit-outline";
  if (/church|tithe|gift|donat/.test(n)) return "gift-outline";
  if (/cloth|shoe/.test(n)) return "shirt-outline";
  if (/fun|entertain|movie|outing/.test(n)) return "happy-outline";
  return "receipt-outline";
}
