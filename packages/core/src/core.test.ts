import { describe, expect, it } from "vitest";
import {
  allocate,
  buildInvoice,
  can,
  computePayApp,
  computeTax,
  formatNumber,
  formatUSD,
  invoiceFromPayApp,
  invoiceStatus,
  isOffSite,
  mfaRequired,
  paidBreakAllowance,
  paidMinutes,
  priceProposal,
  ROLE_TEMPLATES,
  rollForward,
  setModule,
  splitWeek,
  termsToDays,
  addDays,
  toCents,
  clockSkewFlag,
} from "./index";

describe("money", () => {
  it("converts dollars to cents without float drift", () => {
    expect(toCents(0.1) + toCents(0.2)).toBe(toCents(0.3));
    expect(toCents("1,234.56")).toBe(123456);
    expect(toCents(1.005)).toBe(101);
    expect(toCents("abc")).toBe(0);
  });
  it("formats", () => {
    expect(formatUSD(123456)).toBe("$1,234.56");
    expect(formatUSD(-500)).toBe("-$5.00");
  });
  it("allocates exactly", () => {
    const parts = allocate(10000, [1, 1, 1]);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10000);
  });
});

describe("tax", () => {
  it("standard and Virginia formula", () => {
    expect(computeTax(300000, { method: "standard", ratePercent: 6 })).toBe(18000);
    // (3,000.00 / 3) × 6% = 60.00
    expect(computeTax(300000, { method: "virginia", ratePercent: 6 })).toBe(6000);
    expect(computeTax(300000, { method: "none", ratePercent: 6 })).toBe(0);
  });
});

describe("proposal pricing", () => {
  const base = {
    markupPercent: 10,
    management: toCents(2500),
    delivery: toCents(850),
    tax: { method: "standard" as const, ratePercent: 6 },
  };
  it("prints lines that add up to the subtotal and excludes management/delivery from tax", () => {
    const t = priceProposal({
      ...base,
      lines: [
        { id: "a", code: "1a", description: "Base", quantity: 18, unit: "LF", unitCost: toCents(420), showQuantity: true, showUnit: true, includesInstallation: true },
        { id: "b", code: "2", description: "Desk", quantity: 1, unit: "EA", unitCost: toCents(14800), showQuantity: false, showUnit: false, includesInstallation: true },
      ],
    });
    expect(t.cost).toBe(toCents(18 * 420 + 14800));
    expect(t.subtotal).toBe(t.lines.reduce((a, l) => a + l.amount, 0));
    expect(t.subtotal).toBe(toCents((18 * 420 + 14800) * 1.1));
    expect(t.tax).toBe(Math.round(t.subtotal * 0.06));
    expect(t.total).toBe(t.subtotal + toCents(2500) + toCents(850) + t.tax);
  });
});

describe("AIA G702 / G703", () => {
  const lines = [
    { id: "1", itemNo: "1", description: "Lobby panels", scheduledValue: toCents(100000), previousWork: toCents(40000), previousStored: 0 },
    { id: "2", itemNo: "2", description: "Reception desk", scheduledValue: toCents(50000), previousWork: 0, previousStored: 0 },
  ];
  it("computes columns and summary lines", () => {
    const r = computePayApp({
      originalContractSum: toCents(140000),
      netChangeOrders: toCents(10000),
      lines,
      period: [
        { lineId: "1", thisPeriodWork: toCents(20000), storedNow: 0 },
        { lineId: "2", thisPeriodWork: toCents(10000), storedNow: toCents(5000) },
      ],
      retainage: { workPercent: 10, storedPercent: 10 },
      previousCertificates: toCents(36000), // 40,000 less 10% retainage
    });
    expect(r.errors).toEqual([]);
    expect(r.summary.contractSumToDate).toBe(toCents(150000));
    expect(r.summary.totalCompletedAndStored).toBe(toCents(75000));
    expect(r.summary.retainageOnWork).toBe(toCents(7000));
    expect(r.summary.retainageOnStored).toBe(toCents(500));
    expect(r.summary.totalEarnedLessRetainage).toBe(toCents(67500));
    expect(r.summary.currentPaymentDue).toBe(toCents(31500));
    expect(r.summary.balanceToFinishIncludingRetainage).toBe(toCents(82500));
    expect(r.rows[0]!.percentComplete).toBe(60);
  });
  it("flags lines billed over their scheduled value and SOV that does not match the contract", () => {
    const r = computePayApp({
      originalContractSum: toCents(100),
      netChangeOrders: 0,
      lines,
      period: [{ lineId: "2", thisPeriodWork: toCents(60000), storedNow: 0 }],
      retainage: { workPercent: 0, storedPercent: 0 },
      previousCertificates: 0,
    });
    expect(r.errors.join(" ")).toMatch(/more than the scheduled value/);
    expect(r.errors.join(" ")).toMatch(/does not add up/);
  });
  it("rolls forward", () => {
    const next = rollForward(lines, [{ lineId: "1", thisPeriodWork: toCents(20000), storedNow: 0 }]);
    expect(next[0]!.previousWork).toBe(toCents(60000));
  });
});

describe("pay app creates a matching invoice", () => {
  it("invoice total equals G702 current payment due", () => {
    const r = computePayApp({
      originalContractSum: toCents(150000),
      netChangeOrders: 0,
      lines: [{ id: "1", itemNo: "1", description: "Panels", scheduledValue: toCents(150000), previousWork: toCents(40000), previousStored: 0 }],
      period: [{ lineId: "1", thisPeriodWork: toCents(30000), storedNow: 0 }],
      retainage: { workPercent: 10, storedPercent: 10 },
      previousCertificates: toCents(36000),
    });
    const inv = invoiceFromPayApp(
      { id: "pa5", number: 5, periodTo: "2026-11-30", summary: r.summary },
      { totalCompletedAndStored: toCents(40000), totalRetainage: toCents(4000) },
      "Courthouse wall panels, Job 1044",
    );
    expect(inv.warnings).toEqual([]);
    expect(inv.total).toBe(r.summary.currentPaymentDue);
    expect(inv.gross).toBe(toCents(30000));
    expect(inv.retainageWithheld).toBe(toCents(3000));
  });
});

describe("invoice splits", () => {
  const job = { contractToDate: toCents(299500), invoicedGross: toCents(203000), retainageHeld: 0 };
  const opts = { retainagePercent: 10, projectLabel: "Job 1044" };
  it("percent of contract with retainage", () => {
    const inv = buildInvoice(job, { kind: "progress_percent", percent: 25 }, opts);
    expect(inv.gross).toBe(toCents(74875));
    expect(inv.retainageWithheld).toBe(toCents(7487.5));
    expect(inv.total).toBe(inv.gross - inv.retainageWithheld);
    expect(inv.warnings).toEqual([]);
  });
  it("remaining balance", () => {
    const inv = buildInvoice(job, { kind: "remaining" }, { ...opts, retainagePercent: 0 });
    expect(inv.gross).toBe(toCents(96500));
    expect(inv.remainingAfter).toBe(0);
  });
  it("warns when billing more than what is left", () => {
    const inv = buildInvoice(job, { kind: "fixed", amount: toCents(100000) }, opts);
    expect(inv.warnings.join(" ")).toMatch(/more than what is left/);
  });
  it("chosen SOV lines", () => {
    const inv = buildInvoice(
      job,
      { kind: "sov_lines", lines: [{ id: "a", percent: 15 }, { id: "b", percent: 20 }] },
      { ...opts, retainagePercent: 0, sov: [
        { id: "a", label: "1 Lobby", scheduledValue: toCents(142000), billedToDate: toCents(106500) },
        { id: "b", label: "2 Courtroom", scheduledValue: toCents(98500), billedToDate: toCents(59100) },
      ] },
    );
    expect(inv.gross).toBe(toCents(142000 * 0.15 + 98500 * 0.2));
  });
  it("status and due dates", () => {
    expect(termsToDays("Net 30")).toBe(30);
    expect(addDays("2026-11-07", 30)).toBe("2026-12-07");
    expect(invoiceStatus({ voided: false, sentAt: "x", viewedAt: null, total: 100, paid: 0, dueDate: "2026-11-01" }, "2026-11-07")).toBe("overdue");
    expect(invoiceStatus({ voided: false, sentAt: null, viewedAt: null, total: 100, paid: 0, dueDate: null }, "2026-11-07")).toBe("draft");
  });
});

describe("permissions and modules", () => {
  it("roles", () => {
    const est = ROLE_TEMPLATES.find((r) => r.key === "estimator")!;
    expect(can(est, "bids", "edit")).toBe(true);
    expect(can(est, "invoices", "view")).toBe(false);
    expect(mfaRequired(ROLE_TEMPLATES.find((r) => r.key === "owner")!)).toBe(true);
    expect(mfaRequired(ROLE_TEMPLATES.find((r) => r.key === "install_crew")!)).toBe(false);
  });
  it("module dependencies", () => {
    const on = setModule(new Set(), "billing", true);
    expect([...on].sort()).toEqual(["billing", "invoices", "jobs"]);
    const off = setModule(on, "jobs", false);
    expect(off.size).toBe(0);
  });
});

describe("time rules", () => {
  it("paid break allowance", () => {
    expect(paidBreakAllowance(8 * 60)).toBe(20);
    expect(paidBreakAllowance(10 * 60 + 30)).toBe(30);
    expect(paidMinutes({ grossMinutes: 9 * 60, paidBreakMinutes: 40, unpaidBreakMinutes: 30 })).toBe(9 * 60 - 30 - 15);
  });
  it("overtime and leave", () => {
    expect(splitWeek(45 * 60, 8 * 60)).toEqual({ regularMinutes: 2400, overtimeMinutes: 300, leaveMinutes: 480 });
  });
  it("geofence and clock skew", () => {
    expect(isOffSite({ lat: 39.0, lng: -77.0 }, { lat: 39.0, lng: -77.0 }, 1000)).toBe(false);
    expect(isOffSite({ lat: 39.01, lng: -77.0 }, { lat: 39.0, lng: -77.0 }, 1000)).toBe(true);
    expect(clockSkewFlag("2026-11-07T12:00:00Z", "2026-11-07T12:30:00Z")).toBe(true);
    expect(clockSkewFlag("2026-11-07T06:52:00Z", "2026-11-07T07:10:00Z", 10, true)).toBe(false);
  });
});

describe("numbering", () => {
  it("formats patterns", () => {
    expect(formatNumber("{prefix}-{seq:00000}", { prefix: "DM", seq: 10042 })).toBe("DM-10042");
    expect(formatNumber("{prefix}-{year}-{seq:0000}", { prefix: "ACME", seq: 7, date: new Date("2026-03-01") })).toBe("ACME-2026-0007");
    expect(formatNumber("{job}-CO{n}", { prefix: "", seq: 0, job: "DM-10042", n: 1 })).toBe("DM-10042-CO1");
  });
});
