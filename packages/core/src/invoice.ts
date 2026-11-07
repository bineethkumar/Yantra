import { type Cents, fractionOf, percentOf, sumCents } from "./money";
import type { G702Summary } from "./aia";

/**
 * Invoices. Four ways to decide how much to bill, plus retainage, plus the
 * invoice that an AIA pay application creates automatically.
 */
export type InvoiceKind =
  | "progress_percent"
  | "fixed"
  | "sov_lines"
  | "remaining"
  | "pay_app"
  | "change_order"
  | "retainage_release"
  | "deposit";

export interface InvoiceLine {
  description: string;
  quantityLabel: string;
  rate: Cents | null;
  amount: Cents;
  /** Links back to the SOV line, change order or pay app it came from. */
  sourceType?: "sov_line" | "change_order" | "pay_app" | "retainage";
  sourceId?: string;
}

export interface JobBillingState {
  /** Contract + approved change orders. */
  contractToDate: Cents;
  /** Gross amount already invoiced on this job (before retainage). */
  invoicedGross: Cents;
  /** Retainage withheld so far and not yet released. */
  retainageHeld: Cents;
}

export interface SovBillable {
  id: string;
  label: string;
  scheduledValue: Cents;
  billedToDate: Cents;
}

export type SplitInput =
  | { kind: "progress_percent"; percent: number; description?: string }
  | { kind: "fixed"; amount: Cents; description?: string }
  | { kind: "sov_lines"; lines: { id: string; percent: number }[] }
  | { kind: "remaining" };

export interface DraftInvoice {
  kind: InvoiceKind;
  lines: InvoiceLine[];
  gross: Cents;
  retainageWithheld: Cents;
  /** What the customer owes on this invoice. */
  total: Cents;
  /** Remaining to bill on the job after this invoice (gross basis). */
  remainingAfter: Cents;
  warnings: string[];
}

export function remainingToBill(job: JobBillingState): Cents {
  return job.contractToDate - job.invoicedGross;
}

export function buildInvoice(
  job: JobBillingState,
  split: SplitInput,
  opts: { retainagePercent: number; projectLabel: string; sov?: readonly SovBillable[] },
): DraftInvoice {
  const warnings: string[] = [];
  const remaining = remainingToBill(job);
  let lines: InvoiceLine[] = [];

  switch (split.kind) {
    case "progress_percent": {
      if (split.percent <= 0) warnings.push("Enter a percent above zero.");
      const amount = percentOf(job.contractToDate, split.percent);
      lines = [
        {
          description: `${split.description ?? "Progress billing"}: ${split.percent}% of contract\n${opts.projectLabel}`,
          quantityLabel: `${split.percent}%`,
          rate: job.contractToDate,
          amount,
        },
      ];
      break;
    }
    case "fixed": {
      if (split.amount <= 0) warnings.push("Enter an amount above zero.");
      lines = [
        {
          description: `${split.description ?? "Progress payment"}\n${opts.projectLabel}`,
          quantityLabel: "1",
          rate: split.amount,
          amount: split.amount,
        },
      ];
      break;
    }
    case "sov_lines": {
      const sov = new Map((opts.sov ?? []).map((s) => [s.id, s]));
      for (const pick of split.lines) {
        const s = sov.get(pick.id);
        if (!s || pick.percent <= 0) continue;
        const amount = fractionOf(s.scheduledValue, pick.percent / 100);
        if (s.billedToDate + amount > s.scheduledValue) {
          warnings.push(`${s.label}: this would bill more than its scheduled value.`);
        }
        lines.push({
          description: `${s.label}\n${pick.percent}% complete this period`,
          quantityLabel: `${pick.percent}%`,
          rate: s.scheduledValue,
          amount,
          sourceType: "sov_line",
          sourceId: s.id,
        });
      }
      if (lines.length === 0) warnings.push("Choose at least one line.");
      break;
    }
    case "remaining": {
      lines = [
        {
          description: `Remaining contract balance\n${opts.projectLabel}`,
          quantityLabel: "1",
          rate: remaining,
          amount: remaining,
        },
      ];
      break;
    }
  }

  const gross = sumCents(lines.map((l) => l.amount));
  const retainageWithheld = percentOf(gross, opts.retainagePercent);
  if (retainageWithheld > 0) {
    lines.push({
      description: `Less retainage withheld (${opts.retainagePercent}%)`,
      quantityLabel: "",
      rate: null,
      amount: -retainageWithheld,
      sourceType: "retainage",
    });
  }
  const remainingAfter = remaining - gross;
  if (remainingAfter < 0) warnings.push("This invoice is more than what is left on the contract.");

  return {
    kind: split.kind,
    lines,
    gross,
    retainageWithheld,
    total: gross - retainageWithheld,
    remainingAfter,
    warnings,
  };
}

/**
 * The invoice an AIA pay application creates when it is sent.
 * It bills G702 line 8 (current payment due): work completed and stored this
 * period, less the retainage held on it. The invoice and the pay app always
 * agree, so the same work can never be billed twice.
 * `previous` is the prior application's column G total and total retainage
 * (both 0 for the first pay app).
 */
export function invoiceFromPayApp(
  payApp: { id: string; number: number; periodTo: string; summary: G702Summary },
  previous: { totalCompletedAndStored: Cents; totalRetainage: Cents },
  projectLabel: string,
): DraftInvoice {
  const s = payApp.summary;
  const grossThisPeriod = s.totalCompletedAndStored - previous.totalCompletedAndStored;
  const retainageThisPeriod = s.totalRetainage - previous.totalRetainage;
  const lines: InvoiceLine[] = [
    {
      description: `AIA Application for Payment #${payApp.number}, period to ${payApp.periodTo}\n${projectLabel}\nWork completed and stored this period`,
      quantityLabel: "1",
      rate: grossThisPeriod,
      amount: grossThisPeriod,
      sourceType: "pay_app",
      sourceId: payApp.id,
    },
  ];
  if (retainageThisPeriod !== 0) {
    lines.push({
      description: retainageThisPeriod > 0 ? "Less retainage this period" : "Retainage released this period",
      quantityLabel: "",
      rate: null,
      amount: -retainageThisPeriod,
      sourceType: "retainage",
      sourceId: payApp.id,
    });
  }
  const total = grossThisPeriod - retainageThisPeriod;
  const warnings: string[] = [];
  if (total !== s.currentPaymentDue) {
    warnings.push("Invoice total does not match the pay app's current payment due. Check previous certificates.");
  }
  return {
    kind: "pay_app",
    lines,
    gross: grossThisPeriod,
    retainageWithheld: Math.max(0, retainageThisPeriod),
    total,
    remainingAfter: s.contractSumToDate - s.totalCompletedAndStored,
    warnings,
  };
}

/** Invoice that releases retainage held on a job (usually at closeout). */
export function retainageReleaseInvoice(amount: Cents, projectLabel: string): DraftInvoice {
  return {
    kind: "retainage_release",
    lines: [{ description: `Retainage release\n${projectLabel}`, quantityLabel: "1", rate: amount, amount, sourceType: "retainage" }],
    gross: amount,
    retainageWithheld: 0,
    total: amount,
    remainingAfter: 0,
    warnings: [],
  };
}

export type InvoiceStatus = "draft" | "sent" | "viewed" | "partly_paid" | "paid" | "overdue" | "void";

export function invoiceStatus(inv: {
  voided: boolean;
  sentAt: string | null;
  viewedAt: string | null;
  total: Cents;
  paid: Cents;
  dueDate: string | null;
}, today: string): InvoiceStatus {
  if (inv.voided) return "void";
  if (!inv.sentAt) return "draft";
  if (inv.paid >= inv.total) return "paid";
  if (inv.dueDate && inv.dueDate < today) return "overdue";
  if (inv.paid > 0) return "partly_paid";
  return inv.viewedAt ? "viewed" : "sent";
}

/** Adds days to an ISO date (yyyy-mm-dd), UTC-safe. */
export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function termsToDays(terms: string): number {
  const m = /net\s*(\d+)/i.exec(terms);
  if (m) return Number(m[1]);
  return /receipt/i.test(terms) ? 0 : 30;
}
