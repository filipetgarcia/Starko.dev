-- Starko: asset library, partner hub, allocations, proof approval, AI inbox and activation plans.
-- Run once in Supabase: Dashboard → SQL Editor → New query → paste → Run.

-- ─────────────────────────────────────────────────────────────
-- Asset library: every partner asset is either live, scheduled or archived.
-- Archived assets are kept forever so they can be restored.
-- ─────────────────────────────────────────────────────────────
alter table public.assets
  add column if not exists title text,
  add column if not exists kind text not null default 'artwork'
    check (kind in ('artwork', 'logo', 'video', 'social', 'guidelines', 'copy', 'other')),
  add column if not exists channel text
    check (channel in ('led', 'in_bowl', 'concourse', 'social', 'hospitality', 'print', 'web', 'other')),
  add column if not exists lifecycle text not null default 'live'
    check (lifecycle in ('live', 'scheduled', 'archived')),
  add column if not exists archived_at timestamptz,
  add column if not exists replaces_asset_id uuid references public.assets(id) on delete set null,
  add column if not exists uploaded_by text not null default 'partner'
    check (uploaded_by in ('partner', 'club'));

create index if not exists assets_partner_lifecycle_idx on public.assets (partner_id, lifecycle);

-- Partner contact name, shown in the hub
alter table public.partners
  add column if not exists contact_name text,
  add column if not exists contract_end date;

-- ─────────────────────────────────────────────────────────────
-- Allocations: tickets, hospitality and other entitlements per partner,
-- and the requests that use them up.
-- ─────────────────────────────────────────────────────────────
create table if not exists public.allocations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  kind text not null default 'tickets' check (kind in ('tickets', 'hospitality', 'parking', 'experience', 'other')),
  label text not null,
  season text not null default '2026/27',
  total int not null check (total >= 0),
  created_at timestamptz not null default now()
);

create table if not exists public.allocation_requests (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  allocation_id uuid not null references public.allocations(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  fixture_id uuid references public.fixtures(id) on delete set null,
  quantity int not null check (quantity > 0),
  status text not null default 'requested' check (status in ('requested', 'confirmed', 'declined')),
  note text,
  requested_by text not null default 'partner' check (requested_by in ('partner', 'club', 'inbox')),
  created_at timestamptz not null default now()
);

create index if not exists allocations_partner_idx on public.allocations (partner_id);
create index if not exists allocation_requests_allocation_idx on public.allocation_requests (allocation_id);

-- ─────────────────────────────────────────────────────────────
-- Proof: what the partner can see, and whether they've signed it off
-- ─────────────────────────────────────────────────────────────
alter table public.proof
  add column if not exists title text,
  add column if not exists mime_type text,
  add column if not exists shared_with_partner boolean not null default true,
  add column if not exists partner_status text not null default 'pending'
    check (partner_status in ('pending', 'approved', 'queried')),
  add column if not exists partner_comment text,
  add column if not exists reviewed_at timestamptz;

-- ─────────────────────────────────────────────────────────────
-- AI inbox: incoming emails and the actions suggested for each
-- ─────────────────────────────────────────────────────────────
create table if not exists public.inbox_messages (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid references public.partners(id) on delete set null,
  from_name text,
  from_email text not null,
  subject text not null,
  body text not null,
  received_at timestamptz not null default now(),
  status text not null default 'new' check (status in ('new', 'processed', 'done')),
  category text check (category in ('partner', 'league', 'internal', 'prospect', 'other')),
  summary text,
  draft_reply text,
  processed_by text,                     -- model name, or 'rules' when no AI key is set
  processed_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.inbox_actions (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  message_id uuid not null references public.inbox_messages(id) on delete cascade,
  partner_id uuid references public.partners(id) on delete set null,
  fixture_id uuid references public.fixtures(id) on delete set null,
  kind text not null check (kind in ('task', 'obligation', 'allocation_request', 'asset_request', 'activation')),
  title text not null,
  detail text,
  due_date date,
  quantity int,
  status text not null default 'suggested' check (status in ('suggested', 'accepted', 'dismissed', 'done')),
  created_at timestamptz not null default now()
);

create index if not exists inbox_messages_org_idx on public.inbox_messages (organisation_id, received_at desc);
create index if not exists inbox_actions_message_idx on public.inbox_actions (message_id);

-- ─────────────────────────────────────────────────────────────
-- Activation plans: reusable playbooks, and plans made from them
-- ─────────────────────────────────────────────────────────────
create table if not exists public.playbooks (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  name text not null,
  description text,
  created_at timestamptz not null default now()
);

create table if not exists public.playbook_steps (
  id uuid primary key default gen_random_uuid(),
  playbook_id uuid not null references public.playbooks(id) on delete cascade,
  position int not null,
  title text not null,
  offset_days int not null default 0,    -- days relative to the activation date (negative = before)
  owner text not null default 'club' check (owner in ('club', 'partner')),
  needs_proof boolean not null default false
);

create table if not exists public.activations (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  fixture_id uuid references public.fixtures(id) on delete set null,
  playbook_id uuid references public.playbooks(id) on delete set null,
  title text not null,
  activation_date date not null,
  owner_name text,
  status text not null default 'planned' check (status in ('planned', 'in_progress', 'done', 'cancelled')),
  notes text,
  created_at timestamptz not null default now()
);

create table if not exists public.activation_steps (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  activation_id uuid not null references public.activations(id) on delete cascade,
  position int not null,
  title text not null,
  due_date date not null,
  owner text not null default 'club' check (owner in ('club', 'partner')),
  assignee text,
  needs_proof boolean not null default false,
  done_at timestamptz,
  done_by text,
  note text
);

create index if not exists activations_org_idx on public.activations (organisation_id, activation_date);
create index if not exists activation_steps_activation_idx on public.activation_steps (activation_id, position);

-- ─────────────────────────────────────────────────────────────
-- Row-level security, same rule as the other tables: members of the organisation only
-- ─────────────────────────────────────────────────────────────
alter table public.allocations         enable row level security;
alter table public.allocation_requests enable row level security;
alter table public.inbox_messages      enable row level security;
alter table public.inbox_actions       enable row level security;
alter table public.playbooks           enable row level security;
alter table public.activations         enable row level security;
alter table public.activation_steps    enable row level security;
alter table public.playbook_steps      enable row level security;

do $$
declare t text;
begin
  foreach t in array array['allocations', 'allocation_requests', 'inbox_messages', 'inbox_actions',
                           'playbooks', 'activations', 'activation_steps'] loop
    execute format('drop policy if exists "members manage %1$s" on public.%1$I', t);
    execute format(
      'create policy "members manage %1$s" on public.%1$I for all to authenticated
         using (public.is_member(organisation_id))
         with check (public.is_member(organisation_id))', t);
  end loop;
end $$;

drop policy if exists "members manage playbook_steps" on public.playbook_steps;
create policy "members manage playbook_steps" on public.playbook_steps for all to authenticated
  using (exists (select 1 from public.playbooks p where p.id = playbook_id and public.is_member(p.organisation_id)))
  with check (exists (select 1 from public.playbooks p where p.id = playbook_id and public.is_member(p.organisation_id)));
