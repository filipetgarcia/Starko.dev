-- Sales: the people at each partner or prospect, and revenue targets per season.

create table if not exists public.contacts (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid references public.partners(id) on delete cascade,
  prospect_id uuid references public.prospects(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 120),
  role text check (char_length(role) <= 120),
  email text check (char_length(email) <= 200),
  phone text check (char_length(phone) <= 40),
  linkedin_url text check (char_length(linkedin_url) <= 300),
  notes text check (char_length(notes) <= 1000),
  is_decision_maker boolean not null default false,
  created_by text,
  created_at timestamptz not null default now(),
  check (partner_id is not null or prospect_id is not null)
);

create index if not exists contacts_partner_idx on public.contacts (partner_id);
create index if not exists contacts_prospect_idx on public.contacts (prospect_id);
create index if not exists contacts_org_idx on public.contacts (organisation_id);

-- A target for the season: the whole club (owner_name null) or one seller.
create table if not exists public.sales_targets (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  season_start date not null,
  owner_name text check (char_length(owner_name) <= 120),
  amount numeric(14, 2) not null check (amount >= 0),
  created_at timestamptz not null default now()
);

create unique index if not exists sales_targets_unique on public.sales_targets (organisation_id, season_start, coalesce(owner_name, ''));

alter table public.contacts enable row level security;
alter table public.sales_targets enable row level security;

do $$
declare t text;
begin
  foreach t in array array['contacts', 'sales_targets'] loop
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
