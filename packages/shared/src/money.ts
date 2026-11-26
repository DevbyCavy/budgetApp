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

export function sum(values: Money[]): Money {
  return values.reduce((acc, v) => acc.plus(v), ZERO);
}
