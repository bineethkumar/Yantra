-- ============================================================================
-- 0004 · materials, deliveries, daily reports, time, time off, chat,
--        documents, assignments, incidents, customization
-- ============================================================================

-- ------------------------------------------------------------- materials --
create table if not exists public.material_requests (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id),
  material text not null,
  quantity numeric(14,3) not null check (quantity > 0),
  unit text not null default 'EA',
  needed_by date,
  est_cost bigint,
  status text not null default 'requested' check (status in ('requested','approved','ordered','received','rejected','void')),
  supplier_id uuid references public.companies_directory(id),
  tracking_url text,
  approved_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.deliveries (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id),
  scheduled_on date,
  status text not null default 'draft' check (status in ('draft','ready','out','delivered','void')),
  items jsonb not null default '[]'::jsonb,
  signed_by text,
  signature_path text,
  photo_paths text[] not null default '{}',
  delivered_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.daily_reports (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id),
  report_date date not null default current_date,
  crew jsonb not null default '[]'::jsonb,
  notes text,
  weather jsonb,
  photo_paths text[] not null default '{}',
  form jsonb not null default '{}'::jsonb,       -- custom form answers
  status text not null default 'submitted' check (status in ('draft','submitted','approved','void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

-- ------------------------------------------------------------------ time --
-- Punches are append-only. Corrections are separate rows that reference the
-- punch they correct, with a reason; the original is never changed.
create table if not exists public.time_punches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id),
  kind text not null check (kind in ('in','out','break_start','break_end')),
  break_type text check (break_type in ('paid','unpaid')),
  job_id uuid references public.jobs(id),
  device_time timestamptz not null,
  server_time timestamptz not null default now(),
  offline_queued boolean not null default false,
  lat double precision,
  lng double precision,
  off_site boolean not null default false,
  clock_skew boolean not null default false,
  selfie_path text,
  face_match_score real,
  source text not null default 'phone' check (source in ('phone','kiosk','web','manager')),
  corrects_id uuid references public.time_punches(id),
  correction_reason text,
  client_id text unique                          -- offline idempotency key
);
create index if not exists time_punches_user_idx on public.time_punches(user_id, device_time desc);

create table if not exists public.time_off_requests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(user_id) default auth.uid(),
  kind text not null check (kind in ('vacation','sick','personal','family_emergency','unpaid','other')),
  starts_on date not null,
  ends_on date not null check (ends_on >= starts_on),
  hours numeric(6,2),
  note text,
  status text not null default 'pending' check (status in ('pending','approved','denied','void')),
  decided_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------------ chat --
create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('job','record','group','direct')),
  title text,
  job_id uuid references public.jobs(id),
  record_type text,
  record_id uuid,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create unique index if not exists conversations_job_uidx on public.conversations(job_id) where kind = 'job';

create table if not exists public.conversation_members (
  conversation_id uuid not null references public.conversations(id),
  user_id uuid not null references public.profiles(user_id),
  last_read_at timestamptz not null default now(),
  muted boolean not null default false,
  primary key (conversation_id, user_id)
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id),
  sender_id uuid references public.profiles(user_id) default auth.uid(),
  kind text not null default 'text' check (kind in ('text','file','approval_card','system')),
  body text check (char_length(body) <= 8000),
  lang text,
  translations jsonb not null default '{}'::jsonb,   -- { "es": "...", "en": "..." }
  payload jsonb not null default '{}'::jsonb,        -- approval card: { record_type, record_id }
  client_id text unique,
  created_at timestamptz not null default now(),
  edited_at timestamptz
);
create index if not exists messages_conv_idx on public.messages(conversation_id, created_at desc);

create or replace function public.is_member(conv uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.conversation_members where conversation_id = conv and user_id = auth.uid())
$$;

-- ------------------------------------------------------ docs/tasks/safety --
create table if not exists public.documents (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id),
  title text not null,
  storage_path text not null,
  version int not null default 1,
  expires_on date,
  status text not null default 'active' check (status in ('active','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  job_id uuid references public.jobs(id),
  assignee_id uuid references public.profiles(user_id),
  due_on date,
  recurring text,
  status text not null default 'open' check (status in ('open','done','void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.incidents (
  id uuid primary key default gen_random_uuid(),
  job_id uuid references public.jobs(id),
  occurred_at timestamptz not null,
  description text not null,
  severity text not null default 'minor' check (severity in ('near_miss','minor','recordable','serious')),
  corrective_action text,
  photo_paths text[] not null default '{}',
  status text not null default 'open' check (status in ('open','closed','void')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

-- --------------------------------------------------------- customization --
create table if not exists public.custom_fields (
  id uuid primary key default gen_random_uuid(),
  record_type text not null check (record_type in ('bids','jobs','change_orders','material_requests','companies_directory','profiles')),
  key text not null check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  label text not null,
  type text not null check (type in ('text','number','money','date','dropdown','yes_no','person','file')),
  options jsonb not null default '[]'::jsonb,
  required boolean not null default false,
  position int not null default 0,
  status text not null default 'active' check (status in ('active','archived')),
  unique (record_type, key)
);

create table if not exists public.workflow_stages (
  id uuid primary key default gen_random_uuid(),
  record_type text not null,
  key text not null,
  label text not null,
  position int not null,
  color text,
  unique (record_type, key)
);

create table if not exists public.approval_rules (
  id uuid primary key default gen_random_uuid(),
  record_type text not null,
  min_amount bigint,
  approver_role text references public.roles(key),
  approvals_needed int not null default 1,
  enabled boolean not null default true
);

create table if not exists public.dashboard_layouts (
  id uuid primary key default gen_random_uuid(),
  role_key text references public.roles(key),
  user_id uuid references public.profiles(user_id),
  cards jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  check ((role_key is null) <> (user_id is null))
);

select public.protect_table('public.material_requests', 'materials');
select public.protect_table('public.deliveries', 'deliveries');
select public.protect_table('public.daily_reports', 'daily_reports');
select public.protect_table('public.documents', 'documents');
select public.protect_table('public.assignments', 'assignments');
select public.protect_table('public.incidents', 'incidents');

-- Time punches: people add their own; no one updates or deletes them.
alter table public.time_punches enable row level security;
revoke update, delete, truncate on public.time_punches from authenticated, anon, public;
drop policy if exists punches_read on public.time_punches;
create policy punches_read on public.time_punches for select to authenticated
  using (user_id = auth.uid() or (public.has_flag('see_all_time') and public.mfa_satisfied()));
drop policy if exists punches_insert on public.time_punches;
create policy punches_insert on public.time_punches for insert to authenticated
  with check ((user_id = auth.uid() and source in ('phone','web') and corrects_id is null)
              or (public.has_permission('time','approve') and public.mfa_satisfied() and correction_reason is not null));
drop trigger if exists audit_time_punches on public.time_punches;
create trigger audit_time_punches after insert on public.time_punches for each row execute function public.audit_row();

alter table public.time_off_requests enable row level security;
revoke delete on public.time_off_requests from authenticated, anon;
drop policy if exists tor_read on public.time_off_requests;
create policy tor_read on public.time_off_requests for select to authenticated
  using (user_id = auth.uid() or public.has_permission('time_off','approve'));
drop policy if exists tor_insert on public.time_off_requests;
create policy tor_insert on public.time_off_requests for insert to authenticated with check (user_id = auth.uid());
drop policy if exists tor_update on public.time_off_requests;
create policy tor_update on public.time_off_requests for update to authenticated
  using (public.has_permission('time_off','approve') and public.mfa_satisfied())
  with check (public.has_permission('time_off','approve') and public.mfa_satisfied());
drop trigger if exists audit_time_off on public.time_off_requests;
create trigger audit_time_off after insert or update on public.time_off_requests for each row execute function public.audit_row();

-- Chat: only members read and write; messages cannot be deleted.
alter table public.conversations enable row level security;
alter table public.conversation_members enable row level security;
alter table public.messages enable row level security;
revoke delete, truncate on public.messages, public.conversations from authenticated, anon;
drop policy if exists conv_read on public.conversations;
create policy conv_read on public.conversations for select to authenticated using (public.is_member(id));
drop policy if exists conv_create on public.conversations;
create policy conv_create on public.conversations for insert to authenticated with check (public.has_permission('chat','edit'));
drop policy if exists members_read on public.conversation_members;
create policy members_read on public.conversation_members for select to authenticated using (public.is_member(conversation_id));
drop policy if exists members_self_update on public.conversation_members;
create policy members_self_update on public.conversation_members for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists msg_read on public.messages;
create policy msg_read on public.messages for select to authenticated using (public.is_member(conversation_id));
drop policy if exists msg_send on public.messages;
create policy msg_send on public.messages for insert to authenticated
  with check (public.is_member(conversation_id) and sender_id = auth.uid() and kind in ('text','file','approval_card'));
drop policy if exists msg_edit_own on public.messages;
create policy msg_edit_own on public.messages for update to authenticated using (sender_id = auth.uid()) with check (sender_id = auth.uid());

-- Live delivery of new messages to open screens.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    begin alter publication supabase_realtime add table public.messages; exception when duplicate_object then null; end;
  end if;
end $$;

-- Customization tables: everyone reads, settings admins write.
do $$
declare t text;
begin
  foreach t in array array['custom_fields','workflow_stages','approval_rules','dashboard_layouts'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists cfg_read on public.%I', t);
    execute format('create policy cfg_read on public.%I for select to authenticated using (true)', t);
    execute format('drop policy if exists cfg_write on public.%I', t);
    execute format('create policy cfg_write on public.%I for all to authenticated using (public.has_permission(''settings'',''admin'') and public.mfa_satisfied()) with check (public.has_permission(''settings'',''admin'') and public.mfa_satisfied())', t);
    execute format('drop trigger if exists audit_%s on public.%I', t, t);
    execute format('create trigger audit_%s after insert or update on public.%I for each row execute function public.audit_row()', t, t);
  end loop;
end $$;

-- Awarding a bid: creates the job and its chat room in one step.
create or replace function public.award_bid(p_bid_id uuid, p_job_no text, p_contract bigint) returns uuid
language plpgsql security definer set search_path = public as $$
declare b public.bids%rowtype; job uuid; conv uuid;
begin
  if not (public.has_permission('bids','approve') and public.has_permission('jobs','edit') and public.mfa_satisfied()) then
    raise exception 'Not allowed to award bids' using errcode = '42501';
  end if;
  select * into b from public.bids where id = p_bid_id for update;
  if b.status <> 'open' then raise exception 'Bid is not open'; end if;
  insert into public.jobs(job_no, bid_id, name, customer_id, site_address, site_address_parts, original_contract)
  values (p_job_no, b.id, b.project_name, b.customer_id, b.project_address, b.project_address_parts, p_contract)
  returning id into job;
  update public.bids set status = 'awarded', stage = 'awarded' where id = b.id;
  insert into public.conversations(kind, title, job_id) values ('job', p_job_no || ' · ' || b.project_name, job) returning id into conv;
  insert into public.conversation_members(conversation_id, user_id)
  select conv, uid from (select auth.uid() as uid union select unnest(b.estimator_ids)) m where uid is not null
  on conflict do nothing;
  insert into public.messages(conversation_id, sender_id, kind, body)
  values (conv, null, 'system', 'Bid awarded. Job ' || p_job_no || ' created.');
  return job;
end $$;
revoke all on function public.award_bid(uuid, text, bigint) from public, anon;
grant execute on function public.award_bid(uuid, text, bigint) to authenticated;
