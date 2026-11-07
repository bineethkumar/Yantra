/**
 * Document numbering, set per company in Settings → Numbering.
 * Tokens: {prefix} {year} {yy} {seq} {seq:0000} {job} {n}
 *   "{prefix}-{seq:00000}"      → DM-10042
 *   "{prefix}-{year}-{seq:0000}" → ACME-2026-0007
 *   "{job}-CO{n}"               → DM-10042-CO1   (change orders)
 */
export interface NumberContext {
  prefix: string;
  seq: number;
  date?: Date;
  job?: string;
  n?: number;
}

export function formatNumber(pattern: string, ctx: NumberContext): string {
  const year = (ctx.date ?? new Date()).getUTCFullYear();
  return pattern.replace(/\{(prefix|year|yy|seq|job|n)(?::(0+))?\}/g, (_m, token: string, pad?: string) => {
    switch (token) {
      case "prefix":
        return ctx.prefix;
      case "year":
        return String(year);
      case "yy":
        return String(year).slice(-2);
      case "seq":
        return pad ? String(ctx.seq).padStart(pad.length, "0") : String(ctx.seq);
      case "job":
        return ctx.job ?? "";
      case "n":
        return String(ctx.n ?? 1);
      default:
        return "";
    }
  });
}

export const DEFAULT_PATTERNS = {
  estimate: "{prefix}-{seq:00000}",
  job: "{seq}",
  change_order: "{job}-CO{n}",
  invoice: "INV-{seq:0000}",
  pay_app: "{job}-PA{n}",
} as const;
