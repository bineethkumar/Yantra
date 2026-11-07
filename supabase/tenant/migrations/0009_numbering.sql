-- ============================================================================
-- 0009 · simpler numbering. One formatter in the database that matches the app's
-- (tokens: {prefix} {year} {yy} {seq} {seq:0000} {job} {n}), used by pay-app invoices
-- too, plus "next number" read and set for Settings. The next number can only go
-- up, so a number is never issued twice.
-- ============================================================================
create or replace function public.format_doc_number(p_pattern text, p_seq bigint, p_job text default null, p_n int default null)
returns text language plpgsql stable security definer set search_path = public as $$
declare out text := p_pattern; m text[]; pad int;
begin
  out := replace(out, '{prefix}', coalesce((select numbering->>'prefix' from public.company_settings), ''));
  out := replace(out, '{year}', to_char(now(), 'YYYY'));
  out := replace(out, '{yy}', to_char(now(), 'YY'));
  out := replace(out, '{job}', coalesce(p_job, ''));
  out := replace(out, '{n}', coalesce(p_n::text, ''));
  for m in select regexp_matches(out, '\{seq(?::(0+))?\}', 'g') loop
    pad := coalesce(length(m[1]), 0);
    out := regexp_replace(out, '\{seq(?::0+)?\}', case when pad > 0 then lpad(p_seq::text, greatest(pad, length(p_seq::text)), '0') else p_seq::text end);
  end loop;
  return out;
end $$;
revoke all on function public.format_doc_number(text, bigint, text, int) from public, anon;
grant execute on function public.format_doc_number(text, bigint, text, int) to authenticated;

-- What the next estimate and invoice numbers will be (for the Settings preview).
create or replace function public.next_numbers() returns jsonb
language sql stable security definer set search_path = public as $$
  select case when public.has_permission('settings','admin') then jsonb_build_object(
    'estimate', coalesce((select next_value from public.number_sequences where name = 'estimate'), 10001),
    'invoice',  coalesce((select next_value from public.number_sequences where name = 'invoice'), 1001))
  else null end
$$;
revoke all on function public.next_numbers() from public, anon;
grant execute on function public.next_numbers() to authenticated;

-- Sets where a series continues from. Never lower than numbers already used.
create or replace function public.set_next_number(p_kind text, p_next bigint) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  if not (public.has_permission('settings','admin') and public.mfa_satisfied()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  if p_kind not in ('estimate','invoice') then raise exception 'Unknown series'; end if;
  if p_next < 1 or p_next > 999999999 then raise exception 'Choose a number between 1 and 999999999'; end if;
  insert into public.number_sequences(name, next_value) values (p_kind, p_next)
  on conflict (name) do update set next_value = greatest(public.number_sequences.next_value, excluded.next_value)
  returning next_value into v;
  insert into public.audit_log(table_name, record_id, action, changes)
  values ('number_sequences', p_kind, 'setting', jsonb_build_object('requested', p_next, 'next', v));
  return v;
end $$;
revoke all on function public.set_next_number(text, bigint) from public, anon;
grant execute on function public.set_next_number(text, bigint) to authenticated;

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
  -- Same numbering pattern as invoices created in the app (Settings → Numbering).
  inv_no := public.format_doc_number(coalesce(settings.numbering->>'invoice', 'INV-{seq:0000}'),
                                     public.take_number('invoice', 1001));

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
