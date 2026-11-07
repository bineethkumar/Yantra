-- ============================================================================
-- Yantra control center · its own Supabase project, separate from every company.
-- It holds NO business data: only which companies exist, where their servers
-- are, their plan, and the version they run. Company database keys are NOT
-- stored here; they live in the secrets vault (see SECURITY.md).
-- Only platform admins (you) can read it, and only with two-step sign-in.
-- ============================================================================
create extension if not exists pgcrypto;

create table if not exists public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.platform_admins where user_id = auth.uid())
     and coalesce(auth.jwt()->>'aal','aal1') = 'aal2'
$$;

create table if not exists public.tenants (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{1,40}$'),
  name text not null,
  plan text not null default 'starter' check (plan in ('starter','pro','enterprise')),
  status text not null default 'provisioning' check (status in ('provisioning','trial','active','past_due','paused','offboarded')),
  region text not null default 'us-east-1',
  trade text,
  -- Where the company's own servers are. Public values only (URL + anon key);
  -- the service key is kept in the vault under vault_secret_ref.
  supabase_project_ref text unique,
  supabase_url text,
  supabase_anon_key text,
  vault_secret_ref text,
  vercel_project_id text unique,
  dedicated_web boolean not null default true,
  schema_version text,
  app_version text,
  release_wave int not null default 3 check (release_wave between 0 and 3),  -- 0 = internal test company
  stripe_customer_id text,
  trial_ends_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.tenant_domains (
  domain text primary key check (domain ~ '^[a-z0-9.-]+$'),
  tenant_id uuid not null references public.tenants(id),
  is_primary boolean not null default false,
  verified_at timestamptz
);

-- Work-email domains so the mobile app can find a company from an email.
create table if not exists public.tenant_email_domains (
  email_domain text primary key,
  tenant_id uuid not null references public.tenants(id)
);

create table if not exists public.provisioning_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  kind text not null check (kind in ('create','migrate','deploy','offboard')),
  step text not null default 'queued',
  status text not null default 'running' check (status in ('running','succeeded','failed')),
  log jsonb not null default '[]'::jsonb,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create table if not exists public.releases (
  version text primary key,
  schema_version text not null,
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.support_access_grants (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id),
  admin_id uuid not null references public.platform_admins(user_id),
  reason text not null check (char_length(reason) >= 10),
  expires_at timestamptz not null default now() + interval '1 hour',
  created_at timestamptz not null default now()
);

-- Usage numbers only (counts), never business data.
create table if not exists public.usage_daily (
  tenant_id uuid not null references public.tenants(id),
  day date not null,
  active_users int not null default 0,
  storage_mb int not null default 0,
  primary key (tenant_id, day)
);

create table if not exists public.control_audit (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  actor uuid default auth.uid(),
  action text not null,
  tenant_id uuid,
  details jsonb
);

do $$
declare t text;
begin
  foreach t in array array['platform_admins','tenants','tenant_domains','tenant_email_domains','provisioning_jobs','releases','support_access_grants','usage_daily','control_audit'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format('drop policy if exists admins_only on public.%I', t);
    execute format('create policy admins_only on public.%I for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin())', t);
  end loop;
end $$;
revoke update, delete on public.control_audit from authenticated;

-- Public lookup for the mobile app and sign-in: email domain or company code
-- → that company's public address. Returns nothing sensitive.
create or replace function public.lookup_company(p_query text)
returns table (slug text, name text, supabase_url text, supabase_anon_key text, web_url text)
language sql stable security definer set search_path = public as $$
  select t.slug, t.name, t.supabase_url, t.supabase_anon_key,
         'https://' || coalesce((select d.domain from public.tenant_domains d where d.tenant_id = t.id and d.is_primary limit 1), t.slug || '.yantra.app')
    from public.tenants t
   where t.status in ('trial','active','past_due')
     and (t.slug = lower(trim(p_query))
          or t.id = (select e.tenant_id from public.tenant_email_domains e where e.email_domain = lower(split_part(trim(p_query), '@', 2))))
   limit 1
$$;
grant execute on function public.lookup_company(text) to anon, authenticated;
