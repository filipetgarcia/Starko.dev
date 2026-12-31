-- Each club's own time zone, so kickoff times and deadlines show in local time.
alter table public.organisations add column if not exists timezone text not null default 'Europe/London';
