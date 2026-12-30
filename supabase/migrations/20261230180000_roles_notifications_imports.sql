-- Starko: roles, tighter row-level security, notifications and import history.

-- ─────────────────────────────────────────────────────────────
-- Roles: owner and admin manage the team; editors change data; viewers only read.
-- ─────────────────────────────────────────────────────────────
alter table public.memberships drop constraint if exists memberships_role_check;
alter table public.invites     drop constraint if exists invites_role_check;
update public.memberships set role = 'editor' where role = 'member';
update public.invites     set role = 'editor' where role = 'member';
alter table public.memberships
  add constraint memberships_role_check check (role in ('owner', 'admin', 'editor', 'viewer')),
  alter column role set default 'editor';
alter table public.invites
  add constraint invites_role_check check (role in ('owner', 'admin', 'editor', 'viewer')),
  alter column role set default 'editor',
  add column if not exists invited_by text,
  add column if not exists created_at timestamptz not null default now();

-- Can this signed-in user change data in the organisation? (Viewers can't.)
create or replace function public.can_edit(org uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.organisation_id = org and m.user_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'editor')
  );
$$;
revoke execute on function public.can_edit(uuid) from public, anon;
grant execute on function public.can_edit(uuid) to authenticated;

-- Everyone in the organisation reads; only owners, admins and editors write.
do $$
declare t text;
begin
  foreach t in array array['partners', 'fixtures', 'assets', 'obligations', 'upload_links', 'proof',
                           'allocations', 'allocation_requests', 'inbox_messages', 'inbox_actions',
                           'playbooks', 'activations', 'activation_steps'] loop
    execute format('drop policy if exists "members manage %1$s" on public.%1$I', t);
    execute format('drop policy if exists "members read %1$s" on public.%1$I', t);
    execute format('drop policy if exists "editors insert %1$s" on public.%1$I', t);
    execute format('drop policy if exists "editors update %1$s" on public.%1$I', t);
    execute format('drop policy if exists "editors delete %1$s" on public.%1$I', t);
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

drop policy if exists "members manage playbook_steps" on public.playbook_steps;
create policy "members read playbook_steps" on public.playbook_steps for select to authenticated
  using (exists (select 1 from public.playbooks p where p.id = playbook_id and public.is_member(p.organisation_id)));
create policy "editors change playbook_steps" on public.playbook_steps for all to authenticated
  using (exists (select 1 from public.playbooks p where p.id = playbook_id and public.can_edit(p.organisation_id)))
  with check (exists (select 1 from public.playbooks p where p.id = playbook_id and public.can_edit(p.organisation_id)));

-- When an invited email signs up, give it access and use up the invite.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.memberships (organisation_id, user_id, role, display_name)
  select i.organisation_id, new.id, i.role, i.display_name
  from public.invites i
  where lower(i.email) = lower(new.email)
  on conflict do nothing;
  delete from public.invites i where lower(i.email) = lower(new.email);
  return new;
end;
$$;
revoke execute on function public.handle_new_user() from public, anon, authenticated;

-- ─────────────────────────────────────────────────────────────
-- Notifications: off until someone switches them on.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.notification_settings (
  organisation_id uuid primary key references public.organisations(id) on delete cascade,
  staff_digest boolean not null default false,
  staff_recipients text[] not null default '{}',
  partner_reminders boolean not null default false,
  reminder_lead_days int not null default 7 check (reminder_lead_days between 1 and 30),
  reminder_gap_days int not null default 3 check (reminder_gap_days between 1 and 14),
  updated_at timestamptz not null default now(),
  updated_by text
);

create table if not exists public.notification_log (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  kind text not null check (kind in ('staff_digest', 'partner_reminder', 'test')),
  partner_id uuid references public.partners(id) on delete set null,
  recipient text not null,
  subject text not null,
  status text not null check (status in ('sent', 'failed')),
  error text,
  created_at timestamptz not null default now()
);
create index if not exists notification_log_org_idx on public.notification_log (organisation_id, created_at desc);
create index if not exists notification_log_partner_idx on public.notification_log (partner_id, created_at desc);

-- ─────────────────────────────────────────────────────────────
-- Spreadsheet imports: a record of each one, for the audit trail.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.import_runs (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  kind text not null check (kind in ('partners', 'fixtures', 'obligations', 'allocations')),
  file_name text,
  rows_total int not null,
  rows_imported int not null,
  rows_skipped int not null,
  created_by text,
  created_at timestamptz not null default now()
);
create index if not exists import_runs_org_idx on public.import_runs (organisation_id, created_at desc);

alter table public.notification_settings enable row level security;
alter table public.notification_log      enable row level security;
alter table public.import_runs           enable row level security;

create policy "members read notification_settings" on public.notification_settings
  for select to authenticated using (public.is_member(organisation_id));
create policy "members read notification_log" on public.notification_log
  for select to authenticated using (public.is_member(organisation_id));
create policy "members read import_runs" on public.import_runs
  for select to authenticated using (public.is_member(organisation_id));
