-- Ticketing alerts, club-raised requests, and rescheduled fixtures.

alter table public.notification_settings
  add column if not exists ticketing_alerts boolean not null default false,
  add column if not exists ticketing_recipients text[] not null default '{}'::text[],
  add column if not exists partner_request_updates boolean not null default false,
  add column if not exists fixture_change_alerts boolean not null default false,
  add column if not exists fixture_change_partners boolean not null default false;

alter table public.notification_log drop constraint if exists notification_log_kind_check;
alter table public.notification_log add constraint notification_log_kind_check
  check (kind in ('staff_digest', 'partner_reminder', 'test', 'ticketing_alert', 'request_update', 'fixture_change'));

-- Who raised a request and how it reached the club, and who decided it.
alter table public.allocation_requests
  add column if not exists channel text check (channel is null or channel in ('hub', 'email', 'phone', 'in_person', 'inbox', 'other')),
  add column if not exists raised_by text,
  add column if not exists decided_by text,
  add column if not exists decided_at timestamptz;

-- Every kick-off change, so the team can see what moved and partners can be told.
create table if not exists public.fixture_changes (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  fixture_id uuid not null references public.fixtures(id) on delete cascade,
  old_kickoff timestamptz not null,
  new_kickoff timestamptz not null,
  source text not null default 'manual' check (source in ('manual', 'import', 'sync')),
  changed_by text,
  moved_items int not null default 0,
  notified int not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists fixture_changes_org_idx on public.fixture_changes (organisation_id, created_at desc);
create index if not exists fixture_changes_fixture_idx on public.fixture_changes (fixture_id);
alter table public.fixture_changes enable row level security;
create policy fixture_changes_read on public.fixture_changes for select using (public.is_member(organisation_id));
create policy fixture_changes_insert on public.fixture_changes for insert with check (public.can_edit(organisation_id));
