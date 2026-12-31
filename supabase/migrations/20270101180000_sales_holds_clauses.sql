-- Sales: category exclusivity, proposals that hold inventory, and a clause library for contracts.

-- Category exclusivity: a partner's business category, and whether their contract makes them
-- the only partner the club can sign in that category.
alter table public.partners add column if not exists category text check (char_length(category) <= 80);
alter table public.contracts add column if not exists category_exclusive boolean not null default false;
alter table public.contracts add column if not exists signed_on date;

-- Which contract a proposal turned into. Once set, its lines stop counting as "pencilled in".
alter table public.contracts add column if not exists proposal_id uuid references public.proposals(id) on delete set null;
alter table public.proposals add column if not exists contract_id uuid references public.contracts(id) on delete set null;

-- ── Clause library ────────────────────────────────────────────
-- The club's approved wording. Contracts copy a clause when it's added, so a signed contract never
-- changes when the library does; the contract shows when its wording differs from the standard.
create table if not exists public.clauses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 20000),
  topic text not null default 'general'
    check (topic in ('general', 'rights', 'payment', 'exclusivity', 'brand', 'term', 'data', 'other')),
  include_by_default boolean not null default true,
  position int not null default 0,
  updated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.contract_clauses (
  id uuid primary key default gen_random_uuid(),
  organisation_id uuid not null references public.organisations(id) on delete cascade,
  contract_id uuid not null references public.contracts(id) on delete cascade,
  clause_id uuid references public.clauses(id) on delete set null,
  title text not null check (char_length(title) between 1 and 160),
  body text not null check (char_length(body) between 1 and 20000),
  position int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists clauses_org_idx on public.clauses (organisation_id, position);
create index if not exists contract_clauses_contract_idx on public.contract_clauses (contract_id, position);
create index if not exists contract_clauses_clause_idx on public.contract_clauses (clause_id);
create index if not exists proposals_contract_idx on public.proposals (contract_id);
create index if not exists contracts_proposal_idx on public.contracts (proposal_id);

alter table public.clauses enable row level security;
alter table public.contract_clauses enable row level security;

do $$
declare t text;
begin
  foreach t in array array['clauses', 'contract_clauses'] loop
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
