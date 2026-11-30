import Decimal from "decimal.js";

// All money math goes through these helpers. Amounts travel as strings ("12.34")
// so they round-trip through NUMERIC(14,2) and JSON without touching floats.

export type Money = Decimal;

export const CURRENCIES = ["USD", "ZiG"] as const;
export type Currency = (typeof CURRENCIES)[number];

export const ZERO = new Decimal(0);

export function money(value: Decimal.Value): Money {
  return new Decimal(value);
}

/** Round down to whole cents. Leftover fractions are left for the caller (free money). */
export function floorCents(value: Money): Money {
  return value.toDecimalPlaces(2, Decimal.ROUND_DOWN);
}

export function toAmountString(value: Money): string {
  return value.toFixed(2);
}

export function min(a: Money, b: Money): Money {
  return Decimal.min(a, b);
}

export function max(a: Money, b: Money): Money {
  return Decimal.max(a, b);
}

/**
 * Converts between USD and ZiG at a rate quoted as "1 USD = zigPerUsd ZiG", which is how the
 * rate is quoted in both directions. The result is rounded down to the cent, so converting
 * never creates money. Shared by the API (which records it) and the app (which previews it).
 */
export function convertAmount(amount: Money, from: Currency, to: Currency, zigPerUsd: Money): Money {
  if (from === to) return amount;
  return floorCents(from === "USD" ? amount.times(zigPerUsd) : amount.div(zigPerUsd));
}

export function sum(values: Money[]): Money {
  return values.reduce((acc, v) => acc.plus(v), ZERO);
}
