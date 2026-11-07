import Link from "next/link";
import { formatUSD } from "@yantra/core";
import { requirePermission } from "@/lib/auth";
import { one } from "@/lib/rel";
import { supabaseServer } from "@/lib/supabase/server";
import { Empty, PageHeader, Td, Th } from "@/components/ui";

export const metadata = { title: "Payments" };

export default async function PaymentsPage() {
  await requirePermission("payments", "view");
  const db = await supabaseServer();
  const { data } = await db.from("payments").select("id, received_on, method, reference, amount, status, payment_allocations(amount, invoices(id, invoice_no))").order("received_on", { ascending: false }).limit(300);
  return (
    <>
      <PageHeader eyebrow="Money · Invoices" title="Payments received" />
      {!data?.length ? <Empty title="No payments yet">Record a payment from an invoice.</Empty> : (
        <div className="overflow-x-auto rounded-ui border border-line bg-white">
          <table className="w-full text-sm">
            <thead><tr><Th>Received</Th><Th>Method</Th><Th>Reference</Th><Th>Applied to</Th><Th right>Amount</Th></tr></thead>
            <tbody>
              {data.map((p) => (
                <tr key={p.id} className={`border-t border-line-2 ${p.status === "void" ? "text-muted line-through" : ""}`}>
                  <Td>{p.received_on}</Td>
                  <Td className="uppercase">{p.method}</Td>
                  <Td mono>{p.reference ?? ""}</Td>
                  <Td>
                    {((p.payment_allocations ?? []) as unknown as { amount: number; invoices: unknown }[]).map((a, i) => {
                      const inv = one(a.invoices as { id: string; invoice_no: string } | null);
                      return inv ? <Link key={i} href={`/invoices/${inv.id}`} className="mr-3 font-mono underline-offset-2 hover:underline">{inv.invoice_no} <span className="text-muted">{formatUSD(Number(a.amount))}</span></Link> : null;
                    })}
                  </Td>
                  <Td right mono>{formatUSD(Number(p.amount))}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
