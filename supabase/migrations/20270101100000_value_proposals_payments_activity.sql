-- Rate card and valuation, proposals, payment schedules, and an activity log.

-- ── Rate card ─────────────────────────────────────────────────
-- What one unit is worth each time it's delivered. Used to estimate the value delivered to a partner
-- and to price proposals. Keys: "placement:led", "allocation:hospitality" and so on.
create table if not exists public.value_rates (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  key text not null,
  unit_value numeric(12, 2) not null check (unit_value >= 0),
  unique (organisation_id, key)
);
alter table public.inventory_items add column if not exists rate numeric(12, 2) check (rate is null or rate >= 0);
alter table public.contract_rights add column if not exists unit_value numeric(12, 2) check (unit_value is null or unit_value >= 0);

-- ── Proposals ─────────────────────────────────────────────────
create table if not exists public.proposals (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  deal_id uuid not null references public.deals(id) on delete cascade,
  token text not null unique default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  title text not null,
  intro text,
  years int not null default 1 check (years between 1 and 10),
  discount_pct numeric(5, 2) not null default 0 check (discount_pct between 0 and 100),
  valid_until date,
  status text not null default 'draft' check (status in ('draft', 'sent', 'viewed', 'accepted', 'declined')),
  sent_at timestamptz,
  viewed_at timestamptz,
  responded_at timestamptz,
  responder_name text,
  response_note text,
  created_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.proposal_lines (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  proposal_id uuid not null references public.proposals(id) on delete cascade,
  inventory_item_id uuid references public.inventory_items(id) on delete set null,
  description text not null,
  placement text,
  quantity int not null default 1 check (quantity between 1 and 10000),
  times int not null default 1 check (times between 1 and 1000),   -- e.g. 23 home matches
  unit_label text,                                                -- e.g. "per home match"
  unit_price numeric(12, 2) not null default 0 check (unit_price >= 0),
  position int not null default 0
);
create index if not exists proposals_org_idx on public.proposals (organisation_id, created_at desc);
create index if not exists proposals_deal_idx on public.proposals (deal_id);
create index if not exists proposal_lines_proposal_idx on public.proposal_lines (proposal_id, position);
create index if not exists proposal_lines_inventory_idx on public.proposal_lines (inventory_item_id);

-- ── Payments ──────────────────────────────────────────────────
create table if not exists public.contract_payments (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  contract_id uuid not null references public.contracts(id) on delete cascade,
  partner_id uuid not null references public.partners(id) on delete cascade,
  due_date date not null,
  amount numeric(12, 2) not null check (amount >= 0),
  status text not null default 'planned' check (status in ('planned', 'invoiced', 'paid')),
  invoice_ref text,
  invoiced_at date,
  paid_at date,
  note text,
  created_at timestamptz not null default now()
);
create index if not exists contract_payments_org_due_idx on public.contract_payments (organisation_id, due_date);
create index if not exists contract_payments_contract_idx on public.contract_payments (contract_id, due_date);
create index if not exists contract_payments_partner_idx on public.contract_payments (partner_id);

-- ── Activity log ──────────────────────────────────────────────
create table if not exists public.activity_log (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  actor text not null,
  actor_kind text not null default 'staff' check (actor_kind in ('staff', 'partner', 'system')),
  action text not null,           -- e.g. contract.created
  entity text not null,           -- e.g. contract
  entity_id uuid,
  partner_id uuid references public.partners(id) on delete set null,
  summary text not null,
  created_at timestamptz not null default now()
);
create index if not exists activity_log_org_idx on public.activity_log (organisation_id, created_at desc);
create index if not exists activity_log_partner_idx on public.activity_log (partner_id, created_at desc);

-- ── Access ────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['value_rates', 'proposals', 'proposal_lines', 'contract_payments'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select using (public.is_member(organisation_id))', t || '_read', t);
    execute format('create policy %I on public.%I for insert with check (public.can_edit(organisation_id))', t || '_insert', t);
    execute format('create policy %I on public.%I for update using (public.can_edit(organisation_id)) with check (public.can_edit(organisation_id))', t || '_update', t);
    execute format('create policy %I on public.%I for delete using (public.can_edit(organisation_id))', t || '_delete', t);
  end loop;
end $$;

-- The log is append-only: members can read it, nobody can change or delete it through the API.
alter table public.activity_log enable row level security;
create policy activity_log_read on public.activity_log for select using (public.is_member(organisation_id));
