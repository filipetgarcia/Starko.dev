-- Starko: partner contracts, the rights in them, and the club's sellable inventory.
-- A contract's rights generate deliverables (obligations) and allocations automatically.

create table if not exists public.inventory_items (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  placement text check (placement in ('led', 'in_bowl', 'concourse', 'social', 'hospitality', 'print', 'other')),
  unit text not null default 'slots',
  capacity_per_match int not null check (capacity_per_match > 0),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.contracts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  title text not null,
  starts_on date not null,
  ends_on date not null,
  annual_value numeric(12, 2) check (annual_value is null or annual_value >= 0),
  status text not null default 'active' check (status in ('draft', 'active', 'ended')),
  notes text,
  created_at timestamptz not null default now(),
  check (ends_on >= starts_on)
);

create table if not exists public.contract_rights (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  contract_id uuid not null references public.contracts(id) on delete cascade,
  kind text not null default 'deliverable' check (kind in ('deliverable', 'allocation')),
  title text not null,
  -- How often it's owed. Allocations are always per season.
  cadence text not null default 'per_home_match'
    check (cadence in ('per_home_match', 'per_match', 'per_month', 'per_season', 'once')),
  quantity int not null default 1 check (quantity between 1 and 1000),
  competition text,                     -- only matches in this competition, e.g. League
  placement text check (placement in ('led', 'in_bowl', 'concourse', 'social', 'hospitality', 'print', 'other')),
  source text not null default 'contract' check (source in ('contract', 'league')),
  requires_asset boolean not null default true,
  due_date date,                        -- for "once"
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  units int check (units is null or units > 0),   -- inventory used each time
  allocation_kind text check (allocation_kind in ('tickets', 'hospitality', 'parking', 'experience', 'other')),
  position int not null default 0,
  created_at timestamptz not null default now()
);

alter table public.obligations add column if not exists contract_right_id uuid references public.contract_rights(id) on delete set null;
alter table public.allocations add column if not exists contract_right_id uuid references public.contract_rights(id) on delete set null;

create index if not exists inventory_items_org_idx on public.inventory_items (organisation_id);
create index if not exists contracts_org_idx on public.contracts (organisation_id, ends_on);
create index if not exists contracts_partner_idx on public.contracts (partner_id);
create index if not exists contract_rights_contract_idx on public.contract_rights (contract_id, position);
create index if not exists contract_rights_org_idx on public.contract_rights (organisation_id);
create index if not exists contract_rights_inventory_idx on public.contract_rights (inventory_item_id);
create index if not exists obligations_contract_right_idx on public.obligations (contract_right_id);
create index if not exists allocations_contract_right_idx on public.allocations (contract_right_id);

alter table public.inventory_items enable row level security;
alter table public.contracts       enable row level security;
alter table public.contract_rights enable row level security;

do $$
declare t text;
begin
  foreach t in array array['inventory_items', 'contracts', 'contract_rights'] loop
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

-- Deliverables are only created from this date, so a contract set up mid-season doesn't backfill played matches as overdue.
alter table public.contracts add column if not exists track_from date;
