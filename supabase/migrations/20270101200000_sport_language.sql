-- The club's sport (picks the words: kick-off or face-off, pitch or rink) and each partner's
-- language for their hub.
alter table public.organisations add column if not exists sport text not null default 'football'
  check (sport in ('football', 'rugby', 'ice_hockey', 'basketball', 'handball', 'volleyball', 'other'));
alter table public.partners add column if not exists language text not null default 'en'
  check (language in ('en', 'cs', 'pl'));
