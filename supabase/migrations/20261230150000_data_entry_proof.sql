-- Starko: data entry and proof upload.

-- Obligations: a note, and when they were delivered
alter table public.obligations
  add column if not exists notes text,
  add column if not exists delivered_at timestamptz;

-- Proof: an uploaded file or a link (e.g. a playout log in SharePoint), and who added it
alter table public.proof
  add column if not exists external_url text,
  add column if not exists external_provider text
    check (external_provider in ('sharepoint', 'onedrive', 'google_drive', 'dropbox', 'other')),
  add column if not exists size_bytes bigint,
  add column if not exists file_name text,
  add column if not exists added_by text;

alter table public.proof drop constraint if exists proof_link_is_https;
alter table public.proof add constraint proof_link_is_https
  check (external_url is null or external_url like 'https://%');

-- Playout logs often come as spreadsheets: allow CSV and Excel files in the private bucket
update storage.buckets
set allowed_mime_types = array[
  'image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime', 'application/pdf',
  'text/csv', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'application/vnd.ms-excel'
]
where id = 'assets';

create index if not exists obligations_org_due_idx on public.obligations (organisation_id, due_date);
