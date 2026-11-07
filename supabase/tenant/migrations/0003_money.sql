-- ============================================================================
-- 0003 · schedule of values, AIA pay apps, invoices, payments
-- Sending a pay app creates its invoice in the same transaction, and an
-- invoice can belong to at most one pay app, so work is never billed twice.
-- ============================================================================

create table if not exists public.sov_lines (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id),
  position int not null,
  item_no text not null,
  description text not null,
  scheduled_value bigint not null,
  change_order_id uuid references public.change_orders(id),
  status text not null default 'active' check (status in ('active','void')),
  updated_at timestamptz not null default now()
);
create index if not exists sov_lines_job_idx on public.sov_lines(job_id, position);

create table if not exists public.pay_apps (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id),
  number int not null,
  period_to date not null,
  status text not null default 'draft' check (status in ('draft','sent','certified','paid','void')),
  retainage_work_percent numeric(5,2) not null default 10,
  retainage_stored_percent numeric(5,2) not null default 10,
  summary jsonb,          -- G702 summary computed by @yantra/core computePayApp, frozen on send
  sent_at timestamptz,
  sent_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (job_id, number)
);

create table if not exists public.pay_app_lines (
  id uuid primary key default gen_random_uuid(),
  pay_app_id uuid not null references public.pay_apps(id),
  sov_line_id uuid not null references public.sov_lines(id),
  previous_work bigint not null default 0,
  this_period_work bigint not null default 0 check (this_period_work >= 0),
  stored_now bigint not null default 0 check (stored_now >= 0),
  updated_at timestamptz not null default now(),
  unique (pay_app_id, sov_line_id)
);

create table if not exists public.invoices (
  id uuid primary key default gen_random_uuid(),
  invoice_no text not null unique,
  job_id uuid references public.jobs(id),
  customer_id uuid references public.companies_directory(id),
  kind text not null check (kind in ('progress_percent','fixed','sov_lines','remaining','pay_app','change_order','retainage_release','deposit')),
  pay_app_id uuid unique references public.pay_apps(id),   -- one invoice per pay app, ever
  change_order_id uuid references public.change_orders(id),
  issue_date date not null default current_date,
  due_date date,
  terms text not null default 'Net 30',
  po_number text,
  gross bigint not null default 0,
  retainage_withheld bigint not null default 0,
  total bigint not null default 0,
  paid bigint not null default 0,
  status text not null default 'draft' check (status in ('draft','sent','viewed','partly_paid','paid','overdue','void')),
  sent_at timestamptz,
  viewed_at timestamptz,
  pay_token text unique default public.random_token(),
  qbo_id text,                                           -- QuickBooks Online sync reference
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists invoices_status_idx on public.invoices(status, due_date);

create table if not exists public.invoice_lines (
  id uuid primary key default gen_random_uuid(),
  invoice_id uuid not null references public.invoices(id),
  position int not null,
  description text not null,
  quantity_label text not null default '',
  rate bigint,
  amount bigint not null,
  source_type text check (source_type in ('sov_line','change_order','pay_app','retainage')),
  source_id uuid
);

create table if not exists public.payments (
  id uuid primary key default gen_random_uuid(),
  received_on date not null default current_date,
  method text not null check (method in ('check','ach','card','wire','other')),
  reference text,
  amount bigint not null check (amount > 0),
  processor_id text,                 -- e.g. Stripe payment intent; never card numbers
  status text not null default 'recorded' check (status in ('recorded','void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.payment_allocations (
  id uuid primary key default gen_random_uuid(),
  payment_id uuid not null references public.payments(id),
  invoice_id uuid not null references public.invoices(id),
  amount bigint not null check (amount > 0)
);

select public.protect_table('public.sov_lines', 'billing');
select public.protect_table('public.pay_apps', 'billing');
select public.protect_table('public.pay_app_lines', 'billing');
select public.protect_table('public.invoices', 'invoices');
select public.protect_table('public.invoice_lines', 'invoices');
select public.protect_table('public.payments', 'payments');
select public.protect_table('public.payment_allocations', 'payments');

-- Sent invoices and pay apps are frozen; changes go through void + reissue.
create or replace function public.block_sent_money_edits() returns trigger
language plpgsql as $$
begin
  if old.status in ('sent','viewed','partly_paid','paid','certified') and new.status = old.status
     and (to_jsonb(new) - array['updated_at','viewed_at','paid','status','qbo_id']) is distinct from
         (to_jsonb(old) - array['updated_at','viewed_at','paid','status','qbo_id']) then
    raise exception 'Sent documents are locked. Void and reissue instead.';
  end if;
  return new;
end $$;
drop trigger if exists invoices_locked on public.invoices;
create trigger invoices_locked before update on public.invoices for each row execute function public.block_sent_money_edits();
drop trigger if exists pay_apps_locked on public.pay_apps;
create trigger pay_apps_locked before update on public.pay_apps for each row execute function public.block_sent_money_edits();

/*
 * Sends a pay app and creates its invoice in one transaction.
 * The app computes the G702 summary and the invoice lines with @yantra/core
 * (computePayApp + invoiceFromPayApp) and passes them in; the database checks
 * the invoice total equals G702 line 8 before saving anything.
 */
create or replace function public.send_pay_app(
  p_pay_app_id uuid,
  p_summary jsonb,
  p_invoice_lines jsonb,     -- [{description, quantity_label, rate, amount, source_type, source_id}]
  p_invoice_total bigint,
  p_gross bigint,
  p_retainage bigint
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  pa public.pay_apps%rowtype;
  inv_id uuid;
  inv_no text;
  settings public.company_settings%rowtype;
  terms text;
  due int;
  line jsonb;
  pos int := 0;
begin
  if not (public.has_permission('billing','approve') and public.mfa_satisfied()) then
    raise exception 'Not allowed to send pay applications' using errcode = '42501';
  end if;
  select * into pa from public.pay_apps where id = p_pay_app_id for update;
  if not found then raise exception 'Pay application not found'; end if;
  if pa.status <> 'draft' then raise exception 'This pay application was already sent'; end if;
  if (p_summary->>'currentPaymentDue')::bigint is distinct from p_invoice_total then
    raise exception 'Invoice total must equal the pay application''s current payment due';
  end if;

  select * into settings from public.company_settings;
  terms := coalesce(settings.default_terms, 'Net 30');
  due := coalesce(nullif(substring(terms from '(\d+)'), '')::int, 30);
  inv_no := replace(coalesce(settings.numbering->>'invoice', 'INV-{seq:0000}'), '{seq:0000}',
                    lpad(public.take_number('invoice', 1001)::text, 4, '0'));

  insert into public.invoices(invoice_no, job_id, customer_id, kind, pay_app_id, issue_date, due_date, terms,
                              gross, retainage_withheld, total, status, sent_at)
  select inv_no, pa.job_id, j.customer_id, 'pay_app', pa.id, current_date, current_date + due, terms,
         p_gross, p_retainage, p_invoice_total, 'sent', now()
    from public.jobs j where j.id = pa.job_id
  returning id into inv_id;

  for line in select * from jsonb_array_elements(p_invoice_lines) loop
    pos := pos + 1;
    insert into public.invoice_lines(invoice_id, position, description, quantity_label, rate, amount, source_type, source_id)
    values (inv_id, pos, line->>'description', coalesce(line->>'quantity_label',''),
            nullif(line->>'rate','')::bigint, (line->>'amount')::bigint,
            line->>'source_type', nullif(line->>'source_id','')::uuid);
  end loop;

  update public.pay_apps set status = 'sent', summary = p_summary, sent_at = now(), sent_by = auth.uid()
   where id = pa.id;
  insert into public.audit_log(table_name, record_id, action, changes)
  values ('pay_apps', pa.id::text, 'send', jsonb_build_object('invoice_id', inv_id, 'invoice_no', inv_no, 'total', p_invoice_total));
  return inv_id;
end $$;
revoke all on function public.send_pay_app(uuid, jsonb, jsonb, bigint, bigint, bigint) from public, anon;
grant execute on function public.send_pay_app(uuid, jsonb, jsonb, bigint, bigint, bigint) to authenticated;

-- Applying a payment updates each invoice's paid amount and status atomically.
create or replace function public.record_payment(p_payment jsonb, p_allocations jsonb) returns uuid
language plpgsql security definer set search_path = public as $$
declare pay_id uuid; a jsonb; total_alloc bigint := 0;
begin
  if not (public.has_permission('payments','approve') and public.mfa_satisfied()) then
    raise exception 'Not allowed to record payments' using errcode = '42501';
  end if;
  insert into public.payments(received_on, method, reference, amount, processor_id)
  values (coalesce((p_payment->>'received_on')::date, current_date), p_payment->>'method', p_payment->>'reference',
          (p_payment->>'amount')::bigint, p_payment->>'processor_id')
  returning id into pay_id;
  for a in select * from jsonb_array_elements(p_allocations) loop
    total_alloc := total_alloc + (a->>'amount')::bigint;
    insert into public.payment_allocations(payment_id, invoice_id, amount)
    values (pay_id, (a->>'invoice_id')::uuid, (a->>'amount')::bigint);
    update public.invoices i
       set paid = i.paid + (a->>'amount')::bigint,
           status = case when i.paid + (a->>'amount')::bigint >= i.total then 'paid' else 'partly_paid' end
     where i.id = (a->>'invoice_id')::uuid and i.status <> 'void';
  end loop;
  if total_alloc > (p_payment->>'amount')::bigint then
    raise exception 'Allocations are more than the payment amount';
  end if;
  return pay_id;
end $$;
revoke all on function public.record_payment(jsonb, jsonb) from public, anon;
grant execute on function public.record_payment(jsonb, jsonb) to authenticated;

-- Customer-facing invoice view by token (for the emailed "view and pay" link).
create or replace function public.invoice_by_token(tok text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare inv public.invoices%rowtype; result jsonb;
begin
  select * into inv from public.invoices where pay_token = tok and status <> 'void' and status <> 'draft';
  if not found then return null; end if;
  if inv.viewed_at is null then
    update public.invoices set viewed_at = now(), status = case when status = 'sent' then 'viewed' else status end where id = inv.id;
  end if;
  select jsonb_build_object(
    'invoice_no', inv.invoice_no, 'issue_date', inv.issue_date, 'due_date', inv.due_date, 'terms', inv.terms,
    'total', inv.total, 'paid', inv.paid, 'balance', inv.total - inv.paid,
    'company', (select jsonb_build_object('name', name, 'accent', accent_color) from public.company_settings),
    'lines', (select coalesce(jsonb_agg(jsonb_build_object('description', description, 'quantity', quantity_label, 'rate', rate, 'amount', amount) order by position), '[]'::jsonb)
                from public.invoice_lines where invoice_id = inv.id)
  ) into result;
  return result;
end $$;
grant execute on function public.invoice_by_token(text) to anon, authenticated;
