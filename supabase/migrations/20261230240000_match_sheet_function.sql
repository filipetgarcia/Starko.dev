-- Everything the matchday sheet page needs, in one round trip.
create or replace function public.match_sheet(p_org uuid, p_fixture uuid)
returns json
language sql
stable
security invoker
set search_path = ''
as $$
  select json_build_object(
    'fixture', (select row_to_json(f) from (
        select id, opponent, competition, kickoff, is_home, matchday_sponsor_id, match_ball_sponsor_id, sheet_notes, sheet_started_at
        from public.fixtures where id = p_fixture and organisation_id = p_org) f),
    'screens', coalesce((select json_agg(s order by s.position) from (
        select id, name, placement, supplier_name, supplier_email, position from public.screens where organisation_id = p_org) s), '[]'),
    'sources', coalesce((select json_agg(s order by s.position) from (
        select id, name, kind, partner_id, position from public.content_sources where organisation_id = p_org) s), '[]'),
    'items', coalesce((select json_agg(i order by i.position) from (
        select m.id, m.screen_id, m.source_id, m.subgroup, m.title, m.state, m.checked_at, m.checked_by, m.obligation_id, m.note, m.position,
               case when o.id is null then null else json_build_object('title', o.title, 'status', o.status, 'partner_id', o.partner_id) end as obligation
        from public.match_content m left join public.obligations o on o.id = m.obligation_id
        where m.organisation_id = p_org and m.fixture_id = p_fixture) i), '[]'),
    'checklist', coalesce((select json_agg(c order by c.position) from (
        select id, title, screen_id, done_at, done_by, position from public.match_checklist
        where organisation_id = p_org and fixture_id = p_fixture) c), '[]'),
    'partners', coalesce((select json_agg(p order by p.name) from (
        select id, name from public.partners where organisation_id = p_org) p), '[]'),
    'open_deliverables', (select count(*) from public.obligations
        where organisation_id = p_org and fixture_id = p_fixture and status <> 'delivered')
  );
$$;
revoke execute on function public.match_sheet(uuid, uuid) from public, anon, authenticated;
grant execute on function public.match_sheet(uuid, uuid) to service_role;
