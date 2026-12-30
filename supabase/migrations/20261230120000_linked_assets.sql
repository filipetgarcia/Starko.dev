-- Starko: assets can be an uploaded file or a link to a file kept elsewhere
-- (SharePoint, OneDrive, Google Drive, Dropbox). Linked files use no Starko storage.

alter table public.assets
  add column if not exists source text not null default 'upload' check (source in ('upload', 'link')),
  add column if not exists external_url text,
  add column if not exists external_provider text
    check (external_provider in ('sharepoint', 'onedrive', 'google_drive', 'dropbox', 'other'));

alter table public.assets drop constraint if exists assets_link_has_url;
alter table public.assets add constraint assets_link_has_url
  check (source <> 'link' or (external_url is not null and external_url like 'https://%'));
