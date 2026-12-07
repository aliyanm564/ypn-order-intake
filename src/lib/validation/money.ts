/**
 * Money math in integer cents, so results are exact and deterministic.
 * Rounding is half-up (amounts are never negative here).
 */

/** Dollars -> integer cents. */
export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return cents / 100;
}

/** round(n / d) with halves rounded up, for integers n >= 0, d > 0. */
export function divRoundHalfUp(n: number, d: number): number {
  return Math.floor((2 * n + d) / (2 * d));
}

const QTY_SCALE = 1000; // quantities have up to 3 decimals (numeric(12,3))
const RATE_SCALE = 100_000; // tax rates have up to 5 decimals (numeric(7,5))

/** qty x unit price, in cents, rounded half-up. */
export function lineExtendedCents(qty: number, unitPrice: number): number {
  return divRoundHalfUp(Math.round(qty * QTY_SCALE) * toCents(unitPrice), QTY_SCALE);
}

/** subtotal x rate, in cents, rounded half-up. */
export function taxCents(subtotalCents: number, rate: number): number {
  return divRoundHalfUp(subtotalCents * Math.round(rate * RATE_SCALE), RATE_SCALE);
}

/** Formats an amount as "$1,234.50" for flag messages. */
export function formatMoney(amount: number): string {
  return `$${amount.toLocaleString("en-CA", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
