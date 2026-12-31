-- Starko: sales and renewals pipeline, and partner intelligence.

-- Companies the club is talking to that aren't partners yet.
create table if not exists public.prospects (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  website text,
  sector text,
  contact_name text,
  contact_email text,
  linkedin_url text,
  notes text,
  partner_id uuid references public.partners(id) on delete set null,   -- set once they sign
  created_at timestamptz not null default now()
);

create table if not exists public.deals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  kind text not null default 'new' check (kind in ('new', 'renewal', 'upsell')),
  title text not null,
  partner_id uuid references public.partners(id) on delete cascade,
  prospect_id uuid references public.prospects(id) on delete cascade,
  contract_id uuid references public.contracts(id) on delete set null,  -- the contract being renewed
  stage text not null default 'lead'
    check (stage in ('lead', 'contacted', 'meeting', 'proposal', 'negotiation', 'won', 'lost')),
  annual_value numeric(12, 2) check (annual_value is null or annual_value >= 0),
  expected_close date,
  next_step text,
  next_step_due date,
  owner_name text,
  lost_reason text,
  source text,                          -- e.g. "Intelligence: funding round"
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (partner_id is not null or prospect_id is not null)
);

create table if not exists public.deal_activities (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  deal_id uuid not null references public.deals(id) on delete cascade,
  kind text not null default 'note' check (kind in ('note', 'call', 'email', 'meeting', 'stage', 'system')),
  body text not null,
  created_by text,
  created_at timestamptz not null default now()
);

-- News and signals about partners and prospects.
create table if not exists public.intel_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid references public.partners(id) on delete cascade,
  prospect_id uuid references public.prospects(id) on delete cascade,
  title text not null,
  url text not null,
  source text,
  published_at timestamptz,
  signal text not null default 'other'
    check (signal in ('funding', 'expansion', 'leadership', 'sponsorship', 'results', 'award', 'risk', 'other')),
  summary text,
  suggested_action text,
  status text not null default 'new' check (status in ('new', 'actioned', 'dismissed')),
  deal_id uuid references public.deals(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organisation_id, url),
  check (partner_id is not null or prospect_id is not null)
);

-- What to search for, per company. Partners and prospects are watched unless switched off.
alter table public.partners  add column if not exists news_query text, add column if not exists watch_news boolean not null default true, add column if not exists news_checked_at timestamptz;
alter table public.prospects add column if not exists news_query text, add column if not exists watch_news boolean not null default true, add column if not exists news_checked_at timestamptz;

create index if not exists prospects_org_idx on public.prospects (organisation_id);
create index if not exists prospects_partner_idx on public.prospects (partner_id);
create index if not exists deals_org_stage_idx on public.deals (organisation_id, stage);
create index if not exists deals_partner_idx on public.deals (partner_id);
create index if not exists deals_prospect_idx on public.deals (prospect_id);
create index if not exists deals_contract_idx on public.deals (contract_id);
create index if not exists deal_activities_deal_idx on public.deal_activities (deal_id, created_at desc);
create index if not exists deal_activities_org_idx on public.deal_activities (organisation_id);
create index if not exists intel_items_org_idx on public.intel_items (organisation_id, status, published_at desc);
create index if not exists intel_items_partner_idx on public.intel_items (partner_id);
create index if not exists intel_items_prospect_idx on public.intel_items (prospect_id);
create index if not exists intel_items_deal_idx on public.intel_items (deal_id);

do $$
declare t text;
begin
  foreach t in array array['prospects', 'deals', 'deal_activities', 'intel_items'] loop
    execute format('alter table public.%1$I enable row level security', t);
    execute format('create policy "members read %1$s" on public.%1$I for select to authenticated
                      using (public.is_member(organisation_id))', t);
    execute format('create policy "editors insert %1$s" on public.%1$I for insert to authenticated
                      with check (public.can_edit(organisation_id))', t);
    execute format('create policy "editors update %1$s" on public.%1$I for update to authenticated
                      using (public.can_edit(organisation_id)) with check (public.can_edit(organisation_id))', t);
    execute format('create policy "editors delete %1$s" on public.%1$I for delete to authenticated
                      using (public.can_edit(organisation_id))', t);
  end loop;
end $$;
