/** Plain-English names for invoice types. */
export const INVOICE_KIND: Record<string, string> = {
  progress_percent: "% of contract",
  fixed: "Fixed amount",
  sov_lines: "By SOV line",
  remaining: "Remaining balance",
  pay_app: "AIA pay app",
  change_order: "Change order",
  retainage_release: "Retainage release",
  deposit: "Deposit",
};
export const invoiceKind = (k: string) => INVOICE_KIND[k] ?? k.replace(/_/g, " ");
