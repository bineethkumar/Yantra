-- ============================================================================
-- Security tests for the tenant schema. Run after the migrations.
-- Each block tries something a user must or must not be able to do.
-- Any failed expectation raises an exception and stops the run.
-- ============================================================================
\set ON_ERROR_STOP on
reset role;

-- ---------------------------------------------------------------- set up --
insert into public.company_settings(name) values ('Test Millwork') on conflict (id) do nothing;
insert into public.enabled_modules(key, enabled)
select k, true from unnest(array['bids','estimates','jobs','change_orders','submittals','billing','invoices','payments','materials','time','time_off','chat','documents','assignments','incidents','audit','daily_reports','deliveries']) k
on conflict (key) do update set enabled = true;

insert into auth.users(id, email) values
 ('00000000-0000-0000-0000-00000000000a','owner@test'),
 ('00000000-0000-0000-0000-00000000000b','estimator@test'),
 ('00000000-0000-0000-0000-00000000000c','crew@test'),
 ('00000000-0000-0000-0000-00000000000d','crew2@test')
on conflict do nothing;
insert into public.profiles(user_id, full_name, email, role_key) values
 ('00000000-0000-0000-0000-00000000000a','Owner','owner@test','owner'),
 ('00000000-0000-0000-0000-00000000000b','Estimator','estimator@test','estimator'),
 ('00000000-0000-0000-0000-00000000000c','Crew','crew@test','install_crew'),
 ('00000000-0000-0000-0000-00000000000d','Crew Two','crew2@test','install_crew')
on conflict do nothing;

create or replace function pg_temp.as_user(uid text, aal text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', uid, 'aal', aal, 'role', 'authenticated')::text, false);
$$;

-- ------------------------------------------- 1. owner without 2FA blocked --
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal1');
do $$ begin
  begin
    insert into public.bids(project_name) values ('Should fail');
    raise exception 'FAIL: owner without two-step sign-in could create a bid';
  exception when insufficient_privilege then null; -- expected (RLS)
  end;
end $$;

-- ------------------------------------- 2. owner with 2FA does real work --
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal2');
do $$
declare cust uuid; bid uuid; job uuid; sov uuid; pa uuid; inv uuid; n int;
begin
  insert into public.companies_directory(name) values ('Sample Builders') returning id into cust;
  insert into public.bids(project_name, customer_id, estimator_ids) values ('Courthouse wall panels', cust, array['00000000-0000-0000-0000-00000000000b'::uuid]) returning id into bid;
  job := public.award_bid(bid, '1044', 15000000);
  select count(*) into n from public.conversations where job_id = job and kind = 'job';
  if n <> 1 then raise exception 'FAIL: awarding did not create the job chat room'; end if;

  insert into public.sov_lines(job_id, position, item_no, description, scheduled_value)
  values (job, 1, '1', 'Wall panels', 15000000) returning id into sov;
  insert into public.pay_apps(job_id, number, period_to) values (job, 1, '2026-11-30') returning id into pa;
  insert into public.pay_app_lines(pay_app_id, sov_line_id, this_period_work) values (pa, sov, 3000000);

  -- Mismatched invoice total must be refused.
  begin
    perform public.send_pay_app(pa, '{"currentPaymentDue": 2700000}'::jsonb, '[]'::jsonb, 2600000, 3000000, 300000);
    raise exception 'FAIL: pay app sent with an invoice that does not match line 8';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  inv := public.send_pay_app(pa, '{"currentPaymentDue": 2700000}'::jsonb,
    '[{"description":"AIA Application #1","quantity_label":"1","rate":3000000,"amount":3000000,"source_type":"pay_app"},{"description":"Less retainage","quantity_label":"","rate":"","amount":-300000,"source_type":"retainage"}]'::jsonb,
    2700000, 3000000, 300000);
  select count(*) into n from public.invoices where id = inv and pay_app_id = pa and total = 2700000 and status = 'sent';
  if n <> 1 then raise exception 'FAIL: sending the pay app did not create its invoice'; end if;
  select count(*) into n from public.invoice_lines where invoice_id = inv;
  if n <> 2 then raise exception 'FAIL: invoice lines missing'; end if;

  -- Sending twice must be refused (no double billing).
  begin
    perform public.send_pay_app(pa, '{"currentPaymentDue": 2700000}'::jsonb, '[]'::jsonb, 2700000, 3000000, 300000);
    raise exception 'FAIL: pay app was sent twice';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  -- Sent invoices are locked.
  begin
    update public.invoices set total = 1 where id = inv;
    raise exception 'FAIL: a sent invoice was edited';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;

  -- Business records cannot be deleted, even by the owner.
  begin
    delete from public.invoices where id = inv;
    raise exception 'FAIL: owner deleted an invoice';
  exception when insufficient_privilege then null;
  end;

  -- Payment updates the invoice.
  perform public.record_payment('{"method":"check","reference":"1001","amount":2700000}'::jsonb,
                                json_build_array(json_build_object('invoice_id', inv, 'amount', 2700000))::jsonb);
  select count(*) into n from public.invoices where id = inv and status = 'paid' and paid = 2700000;
  if n <> 1 then raise exception 'FAIL: payment did not mark the invoice paid'; end if;

  -- The audit log recorded it and cannot be changed.
  select count(*) into n from public.audit_log where table_name = 'pay_apps' and action = 'send';
  if n < 1 then raise exception 'FAIL: pay app send not in audit log'; end if;
  begin
    update public.audit_log set action = 'insert';
    raise exception 'FAIL: audit log was edited';
  exception when insufficient_privilege then null;
  end;
end $$;

-- ------------------------------- 3. estimator cannot see money or costs --
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'aal2');
do $$ declare n int; begin
  select count(*) into n from public.invoices;
  if n <> 0 then raise exception 'FAIL: estimator can read invoices'; end if;
  select count(*) into n from public.bids;
  if n < 1 then raise exception 'FAIL: estimator cannot read bids'; end if;
  begin
    perform public.approve_change_order(gen_random_uuid());
    raise exception 'FAIL: estimator approved a change order';
  exception when insufficient_privilege then null;
  end;
end $$;

-- --------------------------------- 4. crew: own punches only, append-only --
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c', 'aal1');
do $$ declare n int; p uuid; begin
  insert into public.time_punches(user_id, kind, device_time, source) values (auth.uid(), 'in', now(), 'phone') returning id into p;
  begin
    update public.time_punches set device_time = now() - interval '2 hours' where id = p;
    raise exception 'FAIL: crew edited a time punch';
  exception when insufficient_privilege then null;
  end;
  begin
    insert into public.time_punches(user_id, kind, device_time, source) values ('00000000-0000-0000-0000-00000000000d', 'in', now(), 'phone');
    raise exception 'FAIL: crew clocked in someone else';
  exception when insufficient_privilege then null;
  end;
  select count(*) into n from public.invoices;
  if n <> 0 then raise exception 'FAIL: crew can read invoices'; end if;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000d', 'aal1');
do $$ declare n int; begin
  select count(*) into n from public.time_punches;
  if n <> 0 then raise exception 'FAIL: crew can see another person''s punches'; end if;
end $$;

-- -------------------------------------------- 5. module switched off --
reset role;
update public.enabled_modules set enabled = false where key = 'bids';
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal2');
do $$ declare n int; begin
  select count(*) into n from public.bids;
  if n <> 0 then raise exception 'FAIL: bids readable while the module is off'; end if;
end $$;
reset role;
update public.enabled_modules set enabled = true where key = 'bids';

-- --------------------------------------------- 6. anonymous visitors --
set role anon;
select set_config('request.jwt.claims', '{}', false);
do $$ declare n int; begin
  begin
    select count(*) into n from public.jobs;
    if n > 0 then raise exception 'FAIL: anonymous visitor can read jobs'; end if;
  exception when insufficient_privilege then null;
  end;
end $$;
reset role;

-- ------------------------------------------------ 7. void reasons lock --
set role authenticated;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal2');
do $$
declare inv uuid;
begin
  select id into inv from public.invoices where status = 'paid' limit 1;
  if inv is null then select id into inv from public.invoices where status <> 'void' limit 1; end if;
  -- A void reason can't be smuggled onto a live sent invoice.
  begin
    update public.invoices set void_reason = 'sneaky' where id = inv;
    raise exception 'FAIL: void reason set without voiding';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
end $$;

-- ------------------------------------------- 8. document numbers gated --
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c', 'aal1');
do $$ begin
  begin
    perform public.next_document_number('invoice');
    raise exception 'FAIL: crew could take an invoice number';
  exception when insufficient_privilege then null;
  end;
end $$;
select pg_temp.as_user('00000000-0000-0000-0000-00000000000a', 'aal2');
do $$ declare a bigint; b bigint; begin
  a := public.next_document_number('estimate');
  b := public.next_document_number('estimate');
  if b <> a + 1 then raise exception 'FAIL: document numbers are not sequential'; end if;
end $$;

-- -------------------------------------------------------- 9. chat rules --
select pg_temp.as_user('00000000-0000-0000-0000-00000000000c', 'aal1');
do $$
declare conv uuid; again uuid; msg uuid; n int;
begin
  conv := public.start_conversation('direct', '', array['00000000-0000-0000-0000-00000000000d'::uuid]);
  again := public.start_conversation('direct', '', array['00000000-0000-0000-0000-00000000000d'::uuid]);
  if conv <> again then raise exception 'FAIL: a second direct room was created for the same pair'; end if;
  insert into public.messages(conversation_id, sender_id, body) values (conv, auth.uid(), 'hello') returning id into msg;
  -- Editing may only change the text.
  begin
    update public.messages set kind = 'approval_card' where id = msg;
    raise exception 'FAIL: message kind could be changed';
  exception when raise_exception then
    if sqlerrm like 'FAIL%' then raise; end if;
  end;
  update public.messages set body = 'hello there' where id = msg;
  select count(*) into n from public.messages where id = msg and edited_at is not null;
  if n <> 1 then raise exception 'FAIL: edit was not marked'; end if;
  -- Can't post as someone else.
  begin
    insert into public.messages(conversation_id, sender_id, body) values (conv, '00000000-0000-0000-0000-00000000000d', 'spoof');
    raise exception 'FAIL: could send as another person';
  exception when insufficient_privilege then null;
  end;
end $$;
-- A non-member sees nothing of that room.
select pg_temp.as_user('00000000-0000-0000-0000-00000000000b', 'aal2');
do $$ declare n int; begin
  select count(*) into n from public.messages where body like 'hello%';
  if n <> 0 then raise exception 'FAIL: non-member can read a direct message'; end if;
end $$;
reset role;

select 'ALL SECURITY TESTS PASSED' as result;
