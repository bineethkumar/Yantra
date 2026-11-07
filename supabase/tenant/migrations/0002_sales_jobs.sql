-- ============================================================================
-- 0002 · contacts, bids, proposals, estimates, jobs, change orders, submittals
-- Money is stored in integer cents (bigint) to match @yantra/core.
-- ============================================================================

create table if not exists public.companies_directory (   -- GCs, customers, suppliers
  id uuid primary key default gen_random_uuid(),
  kind text not null default 'customer' check (kind in ('customer','supplier','architect','other')),
  name text not null,
  address text,
  address_parts jsonb not null default '{}'::jsonb,
  contact_name text,
  contact_email text,
  contact_phone text,
  insurance_expires_on date,
  status text not null default 'active' check (status in ('active','archived')),
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists companies_directory_name_idx on public.companies_directory using gin (to_tsvector('simple', name));

create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  project_name text not null,
  project_address text,
  project_address_parts jsonb not null default '{}'::jsonb,
  customer_id uuid references public.companies_directory(id),
  estimator_ids uuid[] not null default '{}',
  due_at timestamptz,
  stage text not null default 'bidding',
  estimate_no text unique,
  bid_value bigint not null default 0,
  loss_reason text,
  status text not null default 'open' check (status in ('open','awarded','lost','void')),
  tags text[] not null default '{}',
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists bids_due_idx on public.bids(due_at) where status = 'open';

-- One priced round: "Proposal 1, 2, 3" before award, "Revision 1, 2" after.
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  bid_id uuid not null references public.bids(id),
  stage text not null default 'proposal' check (stage in ('proposal','revision')),
  round int not null default 1 check (round > 0),
  status text not null default 'draft' check (status in ('draft','sent','accepted','superseded','void')),
  markup_percent numeric(6,2) not null default 0,
  management bigint not null default 0,
  delivery bigint not null default 0,
  tax_method text not null default 'standard' check (tax_method in ('standard','virginia','none')),
  tax_rate numeric(6,3) not null default 6,
  header jsonb not null default '{}'::jsonb,       -- ship to, terms, prepared by, drawings, opening line
  exclusions text,
  terms_conditions text,
  totals jsonb,                                     -- frozen when sent (from @yantra/core priceProposal)
  sent_at timestamptz,
  sent_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  unique (bid_id, stage, round)
);

create table if not exists public.proposal_lines (
  id uuid primary key default gen_random_uuid(),
  proposal_id uuid not null references public.proposals(id),
  position int not null,
  code text not null,
  description text not null,
  drawing_ref text,
  scope text,
  excluded_items text,
  quantity numeric(14,3) not null default 1,
  unit text not null default 'EA',
  unit_cost bigint not null default 0,              -- cost, visible only with see_costs
  show_quantity boolean not null default true,
  show_unit boolean not null default true,
  includes_installation boolean not null default true,
  status text not null default 'active' check (status in ('active','void')),
  updated_at timestamptz not null default now()
);
create index if not exists proposal_lines_proposal_idx on public.proposal_lines(proposal_id, position);

create table if not exists public.jobs (
  id uuid primary key default gen_random_uuid(),
  job_no text not null unique,
  bid_id uuid references public.bids(id),
  name text not null,
  customer_id uuid references public.companies_directory(id),
  site_address text,
  site_address_parts jsonb not null default '{}'::jsonb,
  site_lat double precision,
  site_lng double precision,
  geofence_feet int,
  stage text not null default 'planning',
  original_contract bigint not null default 0,
  retainage_percent numeric(5,2),
  status text not null default 'active' check (status in ('active','on_hold','closed','void')),
  project_manager_id uuid,
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.change_orders (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id),
  number text not null unique,
  title text not null,
  reason text,
  gc_reference text,
  amount bigint not null default 0,               -- may be negative (credit)
  status text not null default 'draft' check (status in ('draft','proposed','sent','approved','rejected','void')),
  approved_at timestamptz,
  approved_by uuid,
  pricing jsonb,                                    -- same structure as a proposal
  custom jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

create table if not exists public.submittals (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.jobs(id),
  code text not null,
  description text not null,
  public_token text not null unique default public.random_token(),
  token_expires_at timestamptz not null default now() + interval '120 days',
  round int not null default 1,
  status text not null default 'pending' check (status in ('pending','approved','approved_as_noted','rejected','void')),
  architect_comment text,
  decided_at timestamptz,
  due_on date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid default auth.uid()
);

select public.protect_table('public.companies_directory', 'bids');
select public.protect_table('public.bids', 'bids');
select public.protect_table('public.proposals', 'estimates');
select public.protect_table('public.proposal_lines', 'estimates');
select public.protect_table('public.jobs', 'jobs');
select public.protect_table('public.change_orders', 'change_orders');
select public.protect_table('public.submittals', 'submittals');

-- Costs are only visible to roles with the see_costs flag.
drop policy if exists costs_gate on public.proposal_lines;
create policy costs_gate on public.proposal_lines as restrictive for select to authenticated
  using (public.has_flag('see_costs'));

-- A sent round is frozen: its lines cannot change any more.
create or replace function public.block_sent_proposal_edits() returns trigger
language plpgsql as $$
begin
  if exists (select 1 from public.proposals p where p.id = coalesce(new.proposal_id, old.proposal_id) and p.status <> 'draft') then
    raise exception 'This round has been sent and is locked. Start a new round to change it.';
  end if;
  return new;
end $$;
drop trigger if exists proposal_lines_locked on public.proposal_lines;
create trigger proposal_lines_locked before insert or update on public.proposal_lines
  for each row execute function public.block_sent_proposal_edits();

-- Approving a change order is its own action with its own permission.
create or replace function public.approve_change_order(co_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (public.has_permission('change_orders','approve') and public.mfa_satisfied()) then
    raise exception 'Not allowed to approve change orders' using errcode = '42501';
  end if;
  update public.change_orders set status = 'approved', approved_at = now(), approved_by = auth.uid()
   where id = co_id and status in ('proposed','sent');
  if not found then raise exception 'Change order is not waiting for approval'; end if;
  insert into public.audit_log(table_name, record_id, action) values ('change_orders', co_id::text, 'approve');
end $$;
revoke all on function public.approve_change_order(uuid) from public, anon;
grant execute on function public.approve_change_order(uuid) to authenticated;

-- Public submittal page: the architect sees and decides on one submittal by token,
-- without signing in. Only this function is exposed; the table is not.
create or replace function public.submittal_by_token(tok text)
returns table (code text, description text, status text, job_name text, company_name text)
language sql stable security definer set search_path = public as $$
  select s.code, s.description, s.status, j.name, (select name from public.company_settings)
    from public.submittals s join public.jobs j on j.id = s.job_id
   where s.public_token = tok and s.token_expires_at > now() and s.status <> 'void'
$$;
create or replace function public.decide_submittal(tok text, decision text, comment text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if decision not in ('approved','approved_as_noted','rejected') then raise exception 'Invalid decision'; end if;
  update public.submittals set status = decision, architect_comment = left(comment, 2000), decided_at = now()
   where public_token = tok and token_expires_at > now() and status = 'pending';
  if not found then raise exception 'This link is no longer valid'; end if;
end $$;
grant execute on function public.submittal_by_token(text) to anon, authenticated;
grant execute on function public.decide_submittal(text, text, text) to anon, authenticated;
