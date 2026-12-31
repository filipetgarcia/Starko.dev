-- Club currency, hospitality guest lists, and hockey/arena placements.

alter table public.organisations
  add column if not exists currency text not null default 'GBP'
    check (currency in ('GBP', 'EUR', 'CZK', 'PLN', 'SEK', 'CHF', 'DKK', 'NOK', 'HUF', 'USD')),
  -- How long before the start partners can still change guest names.
  add column if not exists guest_cutoff_hours int not null default 48 check (guest_cutoff_hours between 0 and 336);

-- One row per named guest, against a ticket or hospitality request for a match.
create table if not exists public.guests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  request_id uuid not null references public.allocation_requests(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  fixture_id uuid references public.fixtures(id) on delete cascade,
  name text not null,
  email text,
  company text,
  dietary text,
  note text,
  added_by text not null default 'partner' check (added_by in ('partner', 'club')),
  checked_in_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists guests_org_fixture_idx on public.guests (organisation_id, fixture_id);
create index if not exists guests_request_idx on public.guests (request_id);
create index if not exists guests_partner_idx on public.guests (partner_id);
create index if not exists allocation_requests_fixture_idx on public.allocation_requests (fixture_id);

alter table public.guests enable row level security;
create policy guests_read on public.guests for select using (public.is_member(organisation_id));
create policy guests_insert on public.guests for insert with check (public.can_edit(organisation_id));
create policy guests_update on public.guests for update using (public.can_edit(organisation_id)) with check (public.can_edit(organisation_id));
create policy guests_delete on public.guests for delete using (public.can_edit(organisation_id));

-- Placements for arenas and other sports: ice and pitch logos, boards, kit, naming rights.
do $$
declare
  t text;
  c text;
begin
  for t, c in select * from (values
    ('obligations', 'obligations_placement_check'),
    ('inventory_items', 'inventory_items_placement_check'),
    ('contract_rights', 'contract_rights_placement_check'),
    ('screens', 'screens_placement_check')) v(t, c)
  loop
    execute format('alter table public.%I drop constraint if exists %I', t, c);
    execute format(
      'alter table public.%I add constraint %I check (placement in (''led'', ''in_bowl'', ''concourse'', ''boards'', ''surface'', ''kit'', ''naming'', ''broadcast'', ''social'', ''hospitality'', ''print'', ''other''))',
      t, c);
  end loop;
end $$;

alter table public.assets drop constraint if exists assets_channel_check;
alter table public.assets add constraint assets_channel_check
  check (channel in ('led', 'in_bowl', 'concourse', 'boards', 'surface', 'kit', 'naming', 'broadcast', 'social', 'hospitality', 'print', 'web', 'other'));

alter table public.allocations add column if not exists guests_per_unit int not null default 1 check (guests_per_unit between 1 and 100);
