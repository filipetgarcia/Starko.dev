-- Starko: the matchday sheet. What runs on each screen at each match, who it's from,
-- what's new or coming off, and the matchday checklist.

-- Screens and other places content runs: LED, exterior screen, in-bowl/IPTV, banner ads...
create table if not exists public.screens (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  placement text check (placement in ('led', 'in_bowl', 'concourse', 'social', 'hospitality', 'print', 'other')),
  supplier_name text,
  supplier_email text,
  position int not null default 0,
  created_at timestamptz not null default now()
);

-- Who supplies content: the league, agencies selling inventory, partners, in-house marketing,
-- local advertisers, club messaging.
create table if not exists public.content_sources (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  kind text not null default 'other' check (kind in ('league', 'agency', 'partner', 'in_house', 'advertiser', 'club', 'other')),
  partner_id uuid references public.partners(id) on delete set null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

-- One line on a match's sheet.
create table if not exists public.match_content (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  screen_id uuid not null references public.screens(id) on delete cascade,
  source_id uuid references public.content_sources(id) on delete set null,
  subgroup text,                          -- e.g. the league's betting partner, "Pitch-facing"
  title text not null,
  -- new: first match it runs; running: carried over; removing: coming off at this match
  state text not null default 'new' check (state in ('new', 'running', 'removing')),
  checked_at timestamptz,                 -- artwork received and checked
  checked_by text,
  obligation_id uuid references public.obligations(id) on delete set null,
  asset_id uuid references public.assets(id) on delete set null,
  note text,
  position int not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.checklist_templates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  title text not null,
  screen_id uuid references public.screens(id) on delete set null,   -- a supplier step for this screen
  position int not null default 0
);

create table if not exists public.match_checklist (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  title text not null,
  screen_id uuid references public.screens(id) on delete set null,
  done_at timestamptz,
  done_by text,
  position int not null default 0
);

alter table public.fixtures
  add column if not exists matchday_sponsor_id uuid references public.partners(id) on delete set null,
  add column if not exists match_ball_sponsor_id uuid references public.partners(id) on delete set null,
  add column if not exists sheet_notes text,
  add column if not exists sheet_started_at timestamptz;

create index if not exists screens_org_idx on public.screens (organisation_id, position);
create index if not exists content_sources_org_idx on public.content_sources (organisation_id, position);
create index if not exists content_sources_partner_idx on public.content_sources (partner_id);
create index if not exists match_content_fixture_idx on public.match_content (fixture_id, screen_id, position);
create index if not exists match_content_org_idx on public.match_content (organisation_id);
create index if not exists match_content_screen_idx on public.match_content (screen_id);
create index if not exists match_content_source_idx on public.match_content (source_id);
create index if not exists match_content_obligation_idx on public.match_content (obligation_id);
create index if not exists match_content_asset_idx on public.match_content (asset_id);
create index if not exists checklist_templates_org_idx on public.checklist_templates (organisation_id, position);
create index if not exists checklist_templates_screen_idx on public.checklist_templates (screen_id);
create index if not exists match_checklist_fixture_idx on public.match_checklist (fixture_id, position);
create index if not exists match_checklist_org_idx on public.match_checklist (organisation_id);
create index if not exists match_checklist_screen_idx on public.match_checklist (screen_id);
create index if not exists fixtures_matchday_sponsor_idx on public.fixtures (matchday_sponsor_id);
create index if not exists fixtures_match_ball_sponsor_idx on public.fixtures (match_ball_sponsor_id);

do $$
declare t text;
begin
  foreach t in array array['screens', 'content_sources', 'match_content', 'checklist_templates', 'match_checklist'] loop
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
