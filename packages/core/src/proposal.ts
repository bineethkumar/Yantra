import { type Cents, percentOf, roundHalfAway, sumCents } from "./money";

/**
 * Sales tax methods.
 *  - "standard": rate × taxable subtotal.
 *  - "virginia": (taxable subtotal ÷ 3) × rate. Used for Virginia jobs, where
 *    only the materials share of furnished-and-installed millwork is taxed.
 *    Management and delivery are excluded from the taxable subtotal either way.
 *  - "none": tax exempt.
 */
export type TaxMethod = "standard" | "virginia" | "none";

export interface TaxRule {
  method: TaxMethod;
  /** Percent, e.g. 6 for 6%. Comes from the company's tax settings. */
  ratePercent: number;
}

export function computeTax(taxableSubtotal: Cents, rule: TaxRule): Cents {
  if (rule.method === "none" || rule.ratePercent <= 0) return 0;
  if (rule.method === "virginia") {
    return roundHalfAway((taxableSubtotal / 3) * (rule.ratePercent / 100));
  }
  return percentOf(taxableSubtotal, rule.ratePercent);
}

/** Suggests the tax method from a job address (the office can override). */
export function suggestTaxMethod(state: string | null | undefined): TaxMethod {
  return (state ?? "").trim().toUpperCase() === "VA" ? "virginia" : "standard";
}

export interface ProposalLineInput {
  id: string;
  /** "1a", "1b", "2"… */
  code: string;
  description: string;
  quantity: number;
  unit: string;
  /** Cost per unit before markup, in cents. */
  unitCost: Cents;
  showQuantity: boolean;
  showUnit: boolean;
  includesInstallation: boolean;
}

export interface ProposalInput {
  lines: readonly ProposalLineInput[];
  /** Percent markup built into the prices the customer sees. */
  markupPercent: number;
  management: Cents;
  delivery: Cents;
  tax: TaxRule;
}

export interface PricedLine extends ProposalLineInput {
  /** Customer-facing unit price (markup included). */
  unitPrice: Cents;
  /** Customer-facing line amount (markup included). */
  amount: Cents;
  /** Internal cost of the line. */
  cost: Cents;
}

export interface ProposalTotals {
  lines: PricedLine[];
  cost: Cents;
  markup: Cents;
  /** Sum of customer-facing line amounts. Taxable base. */
  subtotal: Cents;
  management: Cents;
  delivery: Cents;
  tax: Cents;
  total: Cents;
}

/**
 * Prices a proposal. Markup is applied per line and rounded per line, so the
 * printed lines always add up to the printed subtotal.
 */
export function priceProposal(input: ProposalInput): ProposalTotals {
  const factor = 1 + input.markupPercent / 100;
  const lines: PricedLine[] = input.lines.map((l) => {
    const qty = Number.isFinite(l.quantity) ? l.quantity : 0;
    const cost = roundHalfAway(l.unitCost * qty);
    const unitPrice = roundHalfAway(l.unitCost * factor);
    const amount = roundHalfAway(cost * factor);
    return { ...l, cost, unitPrice, amount };
  });
  const cost = sumCents(lines.map((l) => l.cost));
  const subtotal = sumCents(lines.map((l) => l.amount));
  const tax = computeTax(subtotal, input.tax);
  return {
    lines,
    cost,
    markup: subtotal - cost,
    subtotal,
    management: input.management,
    delivery: input.delivery,
    tax,
    total: subtotal + input.management + input.delivery + tax,
  };
}

/** Wording rules for rounds of pricing (see the product glossary). */
export function roundLabel(stage: "proposal" | "revision" | "change_order", n: number): string {
  if (stage === "proposal") return `Proposal ${n}`;
  if (stage === "revision") return `Revision ${n}`;
  return `CO${n}`;
}
