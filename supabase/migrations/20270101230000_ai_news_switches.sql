-- Clubs can switch off the features that send data to outside services.
alter table public.organisations
  add column if not exists ai_enabled boolean not null default true,
  add column if not exists news_enabled boolean not null default true;
