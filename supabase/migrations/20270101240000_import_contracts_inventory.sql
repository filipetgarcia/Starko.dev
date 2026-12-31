-- Contracts and inventory can now be imported from a spreadsheet too.
alter table public.import_runs drop constraint if exists import_runs_kind_check;
alter table public.import_runs add constraint import_runs_kind_check
  check (kind in ('partners', 'contracts', 'fixtures', 'obligations', 'allocations', 'inventory'));
