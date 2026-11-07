import { type Cents, percentOf, sumCents } from "./money";

/**
 * AIA G702 (Application and Certificate for Payment) and G703 (Continuation
 * Sheet) arithmetic. Column letters follow the printed G703.
 */
export interface SovLine {
  id: string;
  /** A — item number. */
  itemNo: string;
  /** B — description of work. */
  description: string;
  /** C — scheduled value (includes approved change orders added as lines). */
  scheduledValue: Cents;
  /** D — work completed from previous applications (D+E of last period). */
  previousWork: Cents;
  /** Materials presently stored as of the previous application. */
  previousStored: Cents;
}

export interface SovLinePeriod {
  lineId: string;
  /** E — work completed this period. */
  thisPeriodWork: Cents;
  /**
   * F — materials presently stored (not in D or E), as of this application.
   * This replaces the previous stored amount; it is not added to it.
   */
  storedNow: Cents;
}

export interface RetainageRule {
  /** Percent held on completed work, e.g. 10. */
  workPercent: number;
  /** Percent held on stored materials, e.g. 10. */
  storedPercent: number;
}

export interface G703Row {
  lineId: string;
  itemNo: string;
  description: string;
  c_scheduledValue: Cents;
  d_previous: Cents;
  e_thisPeriod: Cents;
  f_storedNow: Cents;
  /** G = D + E + F. */
  g_completedAndStored: Cents;
  /** G ÷ C, 0..100 with two decimals. */
  percentComplete: number;
  /** H = C − G. */
  h_balanceToFinish: Cents;
  /** I — retainage on this line. */
  i_retainage: Cents;
}

export interface G702Summary {
  originalContractSum: Cents;
  netChangeOrders: Cents;
  /** Line 3 = 1 + 2. */
  contractSumToDate: Cents;
  /** Line 4 = column G total. */
  totalCompletedAndStored: Cents;
  /** Line 5a — retainage on completed work. */
  retainageOnWork: Cents;
  /** Line 5b — retainage on stored materials. */
  retainageOnStored: Cents;
  /** Line 5 total. */
  totalRetainage: Cents;
  /** Line 6 = 4 − 5. */
  totalEarnedLessRetainage: Cents;
  /** Line 7 — previous certificates for payment. */
  lessPreviousCertificates: Cents;
  /** Line 8 = 6 − 7. The amount this pay app (and its invoice) bills. */
  currentPaymentDue: Cents;
  /** Line 9 = 3 − 6. */
  balanceToFinishIncludingRetainage: Cents;
}

export interface PayAppResult {
  rows: G703Row[];
  summary: G702Summary;
  errors: string[];
}

export interface PayAppInput {
  originalContractSum: Cents;
  netChangeOrders: Cents;
  lines: readonly SovLine[];
  period: readonly SovLinePeriod[];
  retainage: RetainageRule;
  /** Line 7: total of all previous certificates (current payment due of earlier pay apps). */
  previousCertificates: Cents;
}

export function computePayApp(input: PayAppInput): PayAppResult {
  const errors: string[] = [];
  const byLine = new Map(input.period.map((p) => [p.lineId, p]));
  let retWork = 0;
  let retStored = 0;

  const rows: G703Row[] = input.lines.map((line) => {
    const p = byLine.get(line.id);
    const e = p?.thisPeriodWork ?? 0;
    const f = p?.storedNow ?? 0;
    const d = line.previousWork;
    const g = d + e + f;
    const h = line.scheduledValue - g;
    if (e < 0) errors.push(`Line ${line.itemNo}: work this period cannot be negative.`);
    if (f < 0) errors.push(`Line ${line.itemNo}: stored materials cannot be negative.`);
    if (g > line.scheduledValue) {
      errors.push(`Line ${line.itemNo}: completed and stored is more than the scheduled value.`);
    }
    const rw = percentOf(d + e, input.retainage.workPercent);
    const rs = percentOf(f, input.retainage.storedPercent);
    retWork += rw;
    retStored += rs;
    const pct = line.scheduledValue === 0 ? 0 : Math.round((g / line.scheduledValue) * 10000) / 100;
    return {
      lineId: line.id,
      itemNo: line.itemNo,
      description: line.description,
      c_scheduledValue: line.scheduledValue,
      d_previous: d,
      e_thisPeriod: e,
      f_storedNow: f,
      g_completedAndStored: g,
      percentComplete: pct,
      h_balanceToFinish: h,
      i_retainage: rw + rs,
    };
  });

  const contractSumToDate = input.originalContractSum + input.netChangeOrders;
  const scheduled = sumCents(input.lines.map((l) => l.scheduledValue));
  if (scheduled !== contractSumToDate) {
    errors.push(
      "The schedule of values does not add up to the contract sum to date. Add approved change orders as lines.",
    );
  }
  const totalCompleted = sumCents(rows.map((r) => r.g_completedAndStored));
  const totalRetainage = retWork + retStored;
  const earned = totalCompleted - totalRetainage;
  const due = earned - input.previousCertificates;
  if (due < 0) errors.push("Current payment due is negative. Check previous certificates.");

  return {
    rows,
    errors,
    summary: {
      originalContractSum: input.originalContractSum,
      netChangeOrders: input.netChangeOrders,
      contractSumToDate,
      totalCompletedAndStored: totalCompleted,
      retainageOnWork: retWork,
      retainageOnStored: retStored,
      totalRetainage,
      totalEarnedLessRetainage: earned,
      lessPreviousCertificates: input.previousCertificates,
      currentPaymentDue: due,
      balanceToFinishIncludingRetainage: contractSumToDate - earned,
    },
  };
}

/**
 * Rolls a certified pay app forward: what was billed becomes "previous" for
 * the next application.
 */
export function rollForward(lines: readonly SovLine[], period: readonly SovLinePeriod[]): SovLine[] {
  const byLine = new Map(period.map((p) => [p.lineId, p]));
  return lines.map((l) => {
    const p = byLine.get(l.id);
    return {
      ...l,
      previousWork: l.previousWork + (p?.thisPeriodWork ?? 0),
      previousStored: p?.storedNow ?? l.previousStored,
    };
  });
}
