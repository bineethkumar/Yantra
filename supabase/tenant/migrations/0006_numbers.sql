-- ============================================================================
-- 0006 · document numbers for signed-in users, with a permission check per kind
-- (take_number itself stays private).
-- ============================================================================
create or replace function public.next_document_number(kind text) returns bigint
language plpgsql security definer set search_path = public as $$
declare needed_module text; start_at bigint;
begin
  needed_module := case kind
    when 'estimate' then 'estimates'
    when 'invoice' then 'invoices'
    when 'change_order' then 'change_orders'
    when 'job' then 'jobs'
    else null end;
  if needed_module is null then raise exception 'Unknown number kind'; end if;
  if not (public.has_permission(needed_module, 'edit') and public.mfa_satisfied()) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  start_at := case kind when 'estimate' then 10001 when 'invoice' then 1001 else 1 end;
  return public.take_number(kind, start_at);
end $$;
revoke all on function public.next_document_number(text) from public, anon;
grant execute on function public.next_document_number(text) to authenticated;
