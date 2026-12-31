-- Demo requests from the public website. Only the server (service role) reads or writes these:
-- RLS is on and there are no policies, so the browser keys can't touch them.
create table if not exists public.demo_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  name text not null check (char_length(name) between 1 and 120),
  email text not null check (char_length(email) between 3 and 200),
  club text not null check (char_length(club) between 1 and 160),
  role text check (char_length(role) <= 120),
  country text check (char_length(country) <= 80),
  message text check (char_length(message) <= 2000),
  status text not null default 'new' check (status in ('new', 'contacted', 'booked', 'not_a_fit'))
);

alter table public.demo_requests enable row level security;

create index if not exists demo_requests_email_created_idx on public.demo_requests (email, created_at desc);
