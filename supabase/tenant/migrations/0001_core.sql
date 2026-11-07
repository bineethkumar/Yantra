-- ============================================================================
-- Yantra tenant schema · 0001 core
-- Every company gets its own Supabase project and this schema. There is no
-- company column because no other company's data is ever in this database.
-- Security model:
--   * RLS on every table. Permissions come from the signed-in user's role.
--   * Two-step sign-in (MFA, aal2) is enforced in the database for roles that
--     require it, as a RESTRICTIVE policy on every business table.
--   * No hard deletes on business records: DELETE is revoked; records are
--     voided or archived instead.
--   * Every insert/update is written to an append-only audit log.
-- ============================================================================

create extension if not exists pgcrypto;

-- URL-safe random token (192 bits) for public links such as submittal approval
-- and "view and pay" invoices. Works on every Postgres version Supabase runs.
create or replace function public.random_token() returns text
language sql volatile as $$
  -- 32 random bytes from two v4 UUIDs (core Postgres, cryptographically secure); no extension
  -- needed, so it works whatever schema pgcrypto lives in (Supabase keeps it in "extensions").
  select rtrim(translate(encode(decode(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'hex'), 'base64'), '+/', '-_'), '=')
$$;

-- ---------------------------------------------------------------- settings --
create table if not exists public.company_settings (
  id boolean primary key default true check (id), -- exactly one row
  name text not null,
  legal_name text,
  logo_path text,
  accent_color text not null default '#1E5B4A' check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  address_parts jsonb not null default '{}'::jsonb,
  phone text,
  fax text,
  email text,
  website text,
  languages text[] not null default array['en','es'],
  timezone text not null default 'America/New_York',
  numbering jsonb not null default '{"prefix":"YT","estimate":"{prefix}-{seq:00000}","change_order":"{job}-CO{n}","invoice":"INV-{seq:0000}","pay_app":"{job}-PA{n}"}'::jsonb,
  tax jsonb not null default '{"method":"standard","ratePercent":6}'::jsonb,
  time_rules jsonb not null default '{"basePaidMinutes":20,"baseUpToHours":8,"extraMinutesPerHour":5,"overtimeAfterHours":40,"geofenceFeet":1000}'::jsonb,
  documents jsonb not null default '{}'::jsonb,
  default_terms text not null default 'Net 30',
  retainage_percent numeric(5,2) not null default 10 check (retainage_percent between 0 and 100),
  wording jsonb not null default '{"proposal":"Proposal","revision":"Revision","job":"Job"}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

create table if not exists public.enabled_modules (
  key text primary key,
  enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

-- ------------------------------------------------------------ roles/users --
create table if not exists public.roles (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,40}$'),
  name text not null,
  levels jsonb not null default '{}'::jsonb,   -- { "bids": "edit", ... }
  flags jsonb not null default '{}'::jsonb,    -- { "see_costs": true, ... }
  require_mfa boolean not null default true,
  is_system boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null,
  role_key text not null references public.roles(key),
  language text not null default 'en' check (language in ('en','es')),
  active boolean not null default true,
  work_letter text,                       -- payroll company letter (crews)
  -- Sensitive values are encrypted by the app (AES-256-GCM) before storage.
  payroll_id_enc text,
  phone_enc text,
  pin_hash text,                          -- argon2/scrypt hash, never the PIN
  face_ref_path text,
  last_seen_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists profiles_role_idx on public.profiles(role_key);

-- --------------------------------------------------------------- helpers --
create or replace function public.current_role_key() returns text
language sql stable security definer set search_path = public as $$
  select role_key from public.profiles where user_id = auth.uid() and active
$$;

create or replace function public.level_rank(l text) returns int
language sql immutable as $$
  select case l when 'view' then 1 when 'edit' then 2 when 'approve' then 3 when 'admin' then 4 else 0 end
$$;

-- True when the signed-in user's role grants at least `needed` on `module`.
create or replace function public.has_permission(module text, needed text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select public.level_rank(r.levels->>module) >= public.level_rank(needed)
       from public.profiles p join public.roles r on r.key = p.role_key
      where p.user_id = auth.uid() and p.active),
    false)
$$;

create or replace function public.has_flag(flag text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(
    (select coalesce((r.flags->>flag)::boolean, false)
       from public.profiles p join public.roles r on r.key = p.role_key
      where p.user_id = auth.uid() and p.active),
    false)
$$;

-- Two-step sign-in check. Roles that require MFA must present an aal2 session.
create or replace function public.mfa_satisfied() returns boolean
language sql stable security definer set search_path = public as $$
  select case
    when auth.uid() is null then false
    when coalesce((select r.require_mfa from public.profiles p join public.roles r on r.key = p.role_key
                    where p.user_id = auth.uid()), true) = false then true
    else coalesce(auth.jwt()->>'aal', 'aal1') = 'aal2'
  end
$$;

create or replace function public.module_enabled(k text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select enabled from public.enabled_modules where key = k), false)
$$;

-- ------------------------------------------------------------- sequences --
create table if not exists public.number_sequences (
  name text primary key,
  next_value bigint not null default 1
);

-- Atomically takes the next number for a sequence (estimates, invoices…).
create or replace function public.take_number(seq_name text, start_at bigint default 1) returns bigint
language plpgsql security definer set search_path = public as $$
declare v bigint;
begin
  insert into public.number_sequences(name, next_value) values (seq_name, start_at)
  on conflict (name) do nothing;
  update public.number_sequences set next_value = next_value + 1
   where name = seq_name returning next_value - 1 into v;
  return v;
end $$;
revoke all on function public.take_number(text, bigint) from public, anon;

-- ------------------------------------------------------------- audit log --
create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  actor_aal text default (auth.jwt()->>'aal'),
  table_name text not null,
  record_id text,
  action text not null check (action in ('insert','update','void','approve','send','login','export','support_access','setting')),
  changes jsonb,
  ip inet,
  user_agent text
);
create index if not exists audit_log_record_idx on public.audit_log(table_name, record_id);
create index if not exists audit_log_at_idx on public.audit_log(at desc);

-- Generic trigger: records which columns changed. Attach to business tables.
create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare diff jsonb := '{}'::jsonb; k text;
begin
  if tg_op = 'INSERT' then
    insert into public.audit_log(table_name, record_id, action, changes)
    values (tg_table_name, (to_jsonb(new)->>'id'), 'insert', to_jsonb(new) - array['custom']);
    return new;
  end if;
  for k in select jsonb_object_keys(to_jsonb(new)) loop
    if (to_jsonb(new)->k) is distinct from (to_jsonb(old)->k) and k not in ('updated_at') then
      diff := diff || jsonb_build_object(k, jsonb_build_array(to_jsonb(old)->k, to_jsonb(new)->k));
    end if;
  end loop;
  if diff <> '{}'::jsonb then
    insert into public.audit_log(table_name, record_id, action, changes)
    values (tg_table_name, (to_jsonb(new)->>'id'),
            case when (to_jsonb(new)->>'status') = 'void' and (to_jsonb(old)->>'status') <> 'void' then 'void' else 'update' end,
            diff);
  end if;
  return new;
end $$;

-- The audit log can be appended to, never edited or removed.
alter table public.audit_log enable row level security;
revoke update, delete, truncate on public.audit_log from authenticated, anon, public;
drop policy if exists audit_read on public.audit_log;
create policy audit_read on public.audit_log for select to authenticated
  using (public.has_permission('audit','view') and public.mfa_satisfied());
drop policy if exists audit_append on public.audit_log;
create policy audit_append on public.audit_log for insert to authenticated with check (actor = auth.uid());

create or replace function public.touch_updated_at() returns trigger
language plpgsql as $$ begin new.updated_at := now(); return new; end $$;

-- Applies the standard protections to a business table in one call.
create or replace function public.protect_table(t regclass, module text) returns void
language plpgsql security definer set search_path = public as $$
declare name text := (select relname from pg_class where oid = t);
begin
  execute format('alter table %s enable row level security', t);
  execute format('revoke delete, truncate on %s from authenticated, anon, public', t);
  execute format('drop policy if exists mfa_gate on %s', t);
  execute format('create policy mfa_gate on %s as restrictive for all to authenticated using (public.mfa_satisfied()) with check (public.mfa_satisfied())', t);
  execute format('drop policy if exists module_gate on %s', t);
  execute format('create policy module_gate on %s as restrictive for all to authenticated using (public.module_enabled(%L)) with check (public.module_enabled(%L))', t, module, module);
  execute format('drop policy if exists can_read on %s', t);
  execute format('create policy can_read on %s for select to authenticated using (public.has_permission(%L, ''view''))', t, module);
  execute format('drop policy if exists can_insert on %s', t);
  execute format('create policy can_insert on %s for insert to authenticated with check (public.has_permission(%L, ''edit''))', t, module);
  execute format('drop policy if exists can_update on %s', t);
  execute format('create policy can_update on %s for update to authenticated using (public.has_permission(%L, ''edit'')) with check (public.has_permission(%L, ''edit''))', t, module, module);
  execute format('drop trigger if exists audit_%s on %s', name, t);
  execute format('create trigger audit_%s after insert or update on %s for each row execute function public.audit_row()', name, t);
end $$;
revoke all on function public.protect_table(regclass, text) from public, anon, authenticated;

-- ------------------------------------------------- settings/roles policies --
alter table public.company_settings enable row level security;
alter table public.enabled_modules enable row level security;
alter table public.roles enable row level security;
alter table public.profiles enable row level security;
alter table public.number_sequences enable row level security;

drop policy if exists settings_read on public.company_settings;
create policy settings_read on public.company_settings for select to authenticated using (true);
drop policy if exists settings_write on public.company_settings;
create policy settings_write on public.company_settings for update to authenticated
  using (public.has_permission('settings','admin') and public.mfa_satisfied())
  with check (public.has_permission('settings','admin') and public.mfa_satisfied());

drop policy if exists modules_read on public.enabled_modules;
create policy modules_read on public.enabled_modules for select to authenticated using (true);
drop policy if exists modules_write on public.enabled_modules;
create policy modules_write on public.enabled_modules for all to authenticated
  using (public.has_permission('settings','admin') and public.mfa_satisfied())
  with check (public.has_permission('settings','admin') and public.mfa_satisfied());

drop policy if exists roles_read on public.roles;
create policy roles_read on public.roles for select to authenticated using (true);
drop policy if exists roles_write on public.roles;
create policy roles_write on public.roles for all to authenticated
  using (public.has_permission('users','admin') and public.mfa_satisfied())
  with check (public.has_permission('users','admin') and public.mfa_satisfied());

drop policy if exists profiles_self on public.profiles;
create policy profiles_self on public.profiles for select to authenticated
  using (user_id = auth.uid() or public.has_permission('users','view'));
drop policy if exists profiles_admin on public.profiles;
create policy profiles_admin on public.profiles for update to authenticated
  using (public.has_permission('users','admin') and public.mfa_satisfied())
  with check (public.has_permission('users','admin') and public.mfa_satisfied());
revoke delete on public.profiles from authenticated, anon;

drop trigger if exists audit_company_settings on public.company_settings;
create trigger audit_company_settings after update on public.company_settings for each row execute function public.audit_row();
drop trigger if exists audit_roles on public.roles;
create trigger audit_roles after insert or update on public.roles for each row execute function public.audit_row();
drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after insert or update on public.profiles for each row execute function public.audit_row();
drop trigger if exists audit_enabled_modules on public.enabled_modules;
create trigger audit_enabled_modules after insert or update on public.enabled_modules for each row execute function public.audit_row();
