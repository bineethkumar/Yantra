-- ============================================================================
-- 0007 · void reasons. Nothing is deleted; voided records keep why they were
-- voided. The reason may be set on a sent (locked) document because voiding
-- is the one change allowed after sending.
-- ============================================================================
alter table public.invoices      add column if not exists void_reason text;
alter table public.pay_apps      add column if not exists void_reason text;
alter table public.change_orders add column if not exists void_reason text;

create or replace function public.block_sent_money_edits() returns trigger
language plpgsql as $$
begin
  if old.status = 'void' then
    raise exception 'Voided documents are locked.';
  end if;
  if old.status in ('sent','viewed','partly_paid','paid','certified') then
    -- Allowed after sending: payment progress, viewed time, QuickBooks id, and voiding with a reason.
    if (to_jsonb(new) - array['updated_at','viewed_at','paid','status','qbo_id','void_reason']) is distinct from
       (to_jsonb(old) - array['updated_at','viewed_at','paid','status','qbo_id','void_reason']) then
      raise exception 'Sent documents are locked. Void and reissue instead.';
    end if;
    if new.void_reason is distinct from old.void_reason and new.status <> 'void' then
      raise exception 'A void reason can only be set when voiding.';
    end if;
  end if;
  return new;
end $$;
