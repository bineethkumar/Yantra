/**
 * Money is handled in integer cents everywhere in Yantra.
 * Floating point dollars drift ($0.1 + $0.2 !== $0.3), and on an AIA pay
 * application a one-cent drift is enough for a GC to reject the whole pay app.
 */
export type Cents = number;

/** Dollars (number or numeric string) to cents, rounded half away from zero. */
export function toCents(dollars: number | string | null | undefined): Cents {
  if (dollars === null || dollars === undefined || dollars === "") return 0;
  const n = typeof dollars === "number" ? dollars : Number(String(dollars).replace(/[$,\s]/g, ""));
  if (!Number.isFinite(n)) return 0;
  return roundHalfAway(n * 100);
}

export function fromCents(cents: Cents): number {
  return cents / 100;
}

/** Rounds to the nearest integer, halves away from zero (accounting rounding). */
export function roundHalfAway(n: number): number {
  // Correct tiny binary errors first (e.g. 1.005 * 100 = 100.49999999999999).
  const fixed = Number(n.toFixed(6));
  return Math.sign(fixed) * Math.round(Math.abs(fixed));
}

/** cents × percent (e.g. 6 for 6%) → cents, rounded once. */
export function percentOf(cents: Cents, percent: number): Cents {
  return roundHalfAway((cents * percent) / 100);
}

/** cents × fraction (0..1) → cents, rounded once. */
export function fractionOf(cents: Cents, fraction: number): Cents {
  return roundHalfAway(cents * fraction);
}

export function sumCents(values: readonly Cents[]): Cents {
  return values.reduce((a, b) => a + b, 0);
}

/** $1,234.56 (negative as -$1,234.56). */
export function formatUSD(cents: Cents, opts: { sign?: boolean } = {}): string {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  const body = (abs / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (neg) return `-$${body}`;
  return opts.sign && cents > 0 ? `+$${body}` : `$${body}`;
}

/** 1,234.56 without the dollar sign, as QuickBooks prints amounts in a table. */
export function formatAmount(cents: Cents): string {
  const neg = cents < 0;
  const body = (Math.abs(cents) / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return neg ? `-${body}` : body;
}

/**
 * Splits `total` into parts proportional to `weights`, so the parts always
 * add up to exactly `total` (largest-remainder method).
 */
export function allocate(total: Cents, weights: readonly number[]): Cents[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (sum <= 0 || weights.length === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const floors = raw.map((r) => Math.floor(r));
  let remainder = total - floors.reduce((a, b) => a + b, 0);
  const order = raw
    .map((r, i) => ({ i, frac: r - Math.floor(r) }))
    .sort((a, b) => b.frac - a.frac);
  const out = floors.slice();
  for (let k = 0; remainder > 0 && k < order.length; k++, remainder--) {
    const idx = order[k]!.i;
    out[idx] = out[idx]! + 1;
  }
  return out;
}
