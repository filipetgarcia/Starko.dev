-- Fictional demo data for Riverside FC (Starko). Safe to re-run: it rebuilds the demo workspace.
-- The invite email below is only used once login is added; it can stay as it is for now.
-- Dates are relative to today, so "this week" always has something due.

do $$
declare
  my_email   text := 'YOUR_EMAIL@example.com';
  my_name    text := 'Sam Okafor';

  org        uuid;
  harbour    uuid; northline uuid; brightwater uuid; kestrel uuid; oakmill uuid;
  next_sat   date := current_date + ((6 - extract(dow from current_date)::int + 7) % 7);
  next_fix   uuid;
  past_fix   uuid[];
  i          int;
  ob         uuid;
  pb         uuid;
  act        uuid;
  alloc      uuid;
  later_fix  uuid;
begin
  if next_sat = current_date then next_sat := next_sat + 7; end if;

  delete from public.organisations where slug = 'riverside-fc';

  insert into public.organisations (name, slug) values ('Riverside FC', 'riverside-fc') returning id into org;

  insert into public.invites (email, organisation_id, role, display_name)
  values (lower(my_email), org, 'owner', my_name)
  on conflict (email, organisation_id) do update set role = excluded.role, display_name = excluded.display_name;

  -- If that user already exists (logged in before), give access now as well.
  insert into public.memberships (organisation_id, user_id, role, display_name)
  select org, u.id, 'owner', my_name from auth.users u where lower(u.email) = lower(my_email)
  on conflict do nothing;

  insert into public.partners (organisation_id, name, tier, contact_email) values
    (org, 'Harbour Bank', 'Principal partner', 'partnerships@harbourbank.example') returning id into harbour;
  insert into public.partners (organisation_id, name, tier, contact_email) values
    (org, 'Northline Energy', 'Kit partner', 'brand@northline.example') returning id into northline;
  insert into public.partners (organisation_id, name, tier, contact_email) values
    (org, 'Brightwater Mineral Water', 'Official partner', 'marketing@brightwater.example') returning id into brightwater;
  insert into public.partners (organisation_id, name, tier, contact_email) values
    (org, 'Kestrel Motors', 'Official partner', 'events@kestrelmotors.example') returning id into kestrel;
  insert into public.partners (organisation_id, name, tier, contact_email) values
    (org, 'Oakmill Bakery', 'Community partner', 'hello@oakmill.example') returning id into oakmill;

  -- Fixtures: six past home games, the next one on Saturday, two after it
  for i in 1..6 loop
    insert into public.fixtures (organisation_id, opponent, competition, kickoff, is_home)
    values (org,
            (array['Millbrook Town','Castlegate United','Westford City','Ashby Rovers','Dunmore Athletic','Kingsmere FC'])[i],
            'League', (next_sat - 7 * (7 - i))::timestamptz + interval '15 hours', true)
    returning id into ob;
    past_fix := past_fix || ob;
  end loop;

  insert into public.fixtures (organisation_id, opponent, competition, kickoff, is_home)
  values (org, 'Eastport Albion', 'League', next_sat::timestamptz + interval '15 hours', true) returning id into next_fix;
  insert into public.fixtures (organisation_id, opponent, competition, kickoff, is_home) values
    (org, 'Fenwick Borough', 'League', (next_sat + 14)::timestamptz + interval '15 hours', true),
    (org, 'Holloway Town', 'Cup', (next_sat + 21)::timestamptz + interval '19 hours 45 minutes', true);
  select id into later_fix from public.fixtures where organisation_id = org and opponent = 'Fenwick Borough';

  -- Delivered obligations (46), each with proof: 18 + 12 + 7 + 6 + 3
  for i in 1..46 loop
    insert into public.obligations (organisation_id, partner_id, fixture_id, source, title, placement, requires_asset, due_date, status)
    values (
      org,
      case when i <= 18 then harbour when i <= 30 then northline when i <= 37 then brightwater when i <= 43 then kestrel else oakmill end,
      past_fix[1 + (i % 6)],
      case when i % 5 = 0 then 'league' else 'contract' end,
      (array['LED rotation, 2 × 30 seconds','In-bowl screen advert','Concourse screen loop','Matchday social post','Hospitality box branding','Programme full-page advert'])[1 + (i % 6)],
      (array['led','in_bowl','concourse','social','hospitality','print'])[1 + (i % 6)],
      (i % 6) <> 4,
      next_sat - 7 * (6 - (i % 6)) - 1,
      'delivered')
    returning id into ob;

    insert into public.proof (organisation_id, obligation_id, note)
    values (org, ob, 'Playout log / photo received');
  end loop;

  -- Open obligations this week (12), across 4 partners. 7 have no asset yet, mostly LED for Eastport Albion.
  insert into public.obligations (organisation_id, partner_id, fixture_id, source, title, placement, requires_asset, due_date, status) values
    (org, harbour,     next_fix, 'contract', 'LED rotation, 2 × 30 seconds',        'led',         true,  next_sat - 2, 'open'),
    (org, harbour,     next_fix, 'contract', 'In-bowl screen advert',               'in_bowl',     true,  next_sat - 1, 'open'),
    (org, harbour,     next_fix, 'contract', 'Hospitality box branding',            'hospitality', true,  next_sat - 1, 'in_progress'),
    (org, harbour,     next_fix, 'league',   'League partner LED slot (EFL pack)',  'led',         true,  next_sat - 2, 'open'),
    (org, harbour,     next_fix, 'contract', 'Matchday social post',                'social',      true , next_sat,     'open'),
    (org, northline,   next_fix, 'contract', 'LED rotation, 1 × 30 seconds',        'led',         true,  next_sat - 2, 'open'),
    (org, northline,   next_fix, 'contract', 'Concourse screen loop',               'concourse',   true,  next_sat - 3, 'open'),
    (org, northline,   next_fix, 'contract', 'Player of the match presentation',    'other',       false, next_sat,     'open'),
    (org, brightwater, next_fix, 'contract', 'LED rotation, 1 × 30 seconds',        'led',         true,  next_sat - 2, 'open'),
    (org, brightwater, next_fix, 'contract', 'Concourse screen loop',               'concourse',   true,  next_sat - 3, 'in_progress'),
    (org, kestrel,     next_fix, 'contract', 'LED rotation, 1 × 30 seconds',        'led',         true,  next_sat - 2, 'open'),
    (org, kestrel,     next_fix, 'contract', 'Car display on the concourse',        'other',       false, next_sat,     'open');

  -- Give 3 of the asset-needing open obligations an asset already, leaving 7 missing
  insert into public.assets (organisation_id, partner_id, file_name, version, valid_from, spec_status)
  values (org, harbour, 'harbour-bank-inbowl-v2.mp4', 2, current_date - 30, 'passed') returning id into ob;
  update public.obligations set asset_id = ob where organisation_id = org and partner_id = harbour and placement = 'in_bowl' and status <> 'delivered';

  insert into public.assets (organisation_id, partner_id, file_name, version, valid_from, spec_status)
  values (org, harbour, 'harbour-bank-hospitality-banner.pdf', 1, current_date - 60, 'passed') returning id into ob;
  update public.obligations set asset_id = ob where organisation_id = org and partner_id = harbour and placement = 'hospitality' and status <> 'delivered';

  insert into public.assets (organisation_id, partner_id, file_name, version, valid_from, spec_status)
  values (org, brightwater, 'brightwater-concourse-loop.mp4', 1, current_date - 14, 'pending') returning id into ob;
  update public.obligations set asset_id = ob where organisation_id = org and partner_id = brightwater and placement = 'concourse' and status <> 'delivered';

  -- Upload links waiting on three partners
  insert into public.upload_links (organisation_id, partner_id, created_at) values
    (org, brightwater, now() - interval '3 days'),
    (org, kestrel,     now() - interval '2 days'),
    (org, oakmill,     now() - interval '1 day');

  -- ───────────── Starko additions: contacts, asset library, allocations, proof, playbooks, inbox ─────────────
  update public.partners set contact_name = 'Priya Shah',   contract_end = current_date + 540 where id = harbour;
  update public.partners set contact_name = 'Tom Reilly',   contract_end = current_date + 180 where id = northline;
  update public.partners set contact_name = 'Hannah Moss',  contract_end = current_date + 90  where id = brightwater;
  update public.partners set contact_name = 'Dev Patel',    contract_end = current_date + 300 where id = kestrel;
  update public.partners set contact_name = 'Lucy Fenn',    contract_end = current_date + 45  where id = oakmill;

  -- Tag the assets created above, then add a live set and an archive for each partner
  update public.assets set kind = 'video', channel = 'in_bowl', title = 'In-bowl advert (30s)', uploaded_by = 'partner'
    where organisation_id = org and file_name = 'harbour-bank-inbowl-v2.mp4';
  update public.assets set kind = 'artwork', channel = 'hospitality', title = 'Hospitality box banner'
    where organisation_id = org and file_name = 'harbour-bank-hospitality-banner.pdf';
  update public.assets set kind = 'video', channel = 'concourse', title = 'Concourse loop'
    where organisation_id = org and file_name = 'brightwater-concourse-loop.mp4';

  insert into public.assets (organisation_id, partner_id, title, file_name, kind, channel, version, lifecycle, archived_at, valid_from, valid_to, spec_status, uploaded_by) values
    (org, harbour, 'In-bowl advert (30s)',        'harbour-bank-inbowl-v1.mp4',        'video',      'in_bowl', 1, 'archived', now() - interval '30 days', current_date - 200, current_date - 31, 'passed', 'partner'),
    (org, harbour, 'Primary logo',                'harbour-bank-logo-2026.svg',        'logo',       null,      3, 'live',     null, current_date - 120, null, 'passed', 'partner'),
    (org, harbour, 'Primary logo',                'harbour-bank-logo-2025.svg',        'logo',       null,      2, 'archived', now() - interval '120 days', current_date - 480, current_date - 121, 'passed', 'partner'),
    (org, harbour, 'Brand guidelines',            'harbour-bank-brand-guidelines.pdf', 'guidelines', null,      1, 'live',     null, current_date - 120, null, 'passed', 'partner'),
    (org, harbour, 'Christmas social campaign',   'harbour-xmas-social-1080.mp4',      'social',     'social',  1, 'scheduled', null, current_date + 5, current_date + 12, 'passed', 'partner'),
    (org, harbour, 'Summer savings social post',  'harbour-summer-social.png',         'social',     'social',  1, 'archived', now() - interval '90 days', current_date - 150, current_date - 91, 'passed', 'partner'),
    (org, northline, 'Kit partner logo',          'northline-logo.png',                'logo',       null,      1, 'live',     null, current_date - 200, null, 'passed', 'partner'),
    (org, northline, 'LED rotation 30s',          'northline-led-30s.mp4',             'video',      'led',     2, 'live',     null, current_date - 40, null, 'passed', 'partner'),
    (org, northline, 'LED rotation 30s',          'northline-led-30s-old.mp4',         'video',      'led',     1, 'archived', now() - interval '40 days', current_date - 200, current_date - 41, 'passed', 'partner'),
    (org, brightwater, 'Logo lock-up',            'brightwater-lockup.png',            'logo',       null,      1, 'live',     null, current_date - 100, null, 'passed', 'partner'),
    (org, brightwater, 'Programme advert',        'brightwater-programme-a4.pdf',      'artwork',    'print',   1, 'live',     null, current_date - 60, null, 'passed', 'club'),
    (org, kestrel, 'Showroom LED board',          'kestrel-led-1920.png',              'artwork',    'led',     1, 'live',     null, current_date - 70, null, 'failed', 'partner'),
    (org, oakmill, 'Community logo',              'oakmill-logo.png',                  'logo',       null,      1, 'live',     null, current_date - 300, null, 'passed', 'partner');

  -- Two assets kept in SharePoint and Google Drive, linked rather than uploaded
  insert into public.assets (organisation_id, partner_id, title, file_name, kind, channel, version, lifecycle, valid_from, spec_status, spec_notes, uploaded_by, source, external_url, external_provider) values
    (org, harbour, 'Season photo library', 'SharePoint link', 'other', null, 1, 'live', current_date - 90, 'pending', 'Linked file: check it against the spec by hand.', 'club',
     'link', 'https://riversidefc.sharepoint.com/sites/Partnerships/Shared%20Documents/Harbour%20Bank/Photos', 'sharepoint'),
    (org, kestrel, 'Showroom LED board (fixed)', 'Google Drive link', 'artwork', 'led', 2, 'live', current_date - 2, 'pending', 'Linked file: check it against the spec by hand.', 'partner',
     'link', 'https://drive.google.com/file/d/kestrel-led-board-v2/view', 'google_drive');

  -- Allocations for the season, with some already used
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, harbour, 'tickets', 'Matchday tickets', 120) returning id into alloc;
  insert into public.allocation_requests (organisation_id, allocation_id, partner_id, fixture_id, quantity, status, requested_by, created_at)
    select org, alloc, harbour, f, 8, 'confirmed', 'partner', now() - interval '20 days' from unnest(past_fix[1:6]) f;
  insert into public.allocation_requests (organisation_id, allocation_id, partner_id, fixture_id, quantity, status, note, requested_by)
    values (org, alloc, harbour, next_fix, 10, 'requested', 'Client entertainment for our city-centre branch', 'partner');
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, harbour, 'hospitality', 'Executive box (12 seats)', 10) returning id into alloc;
  insert into public.allocation_requests (organisation_id, allocation_id, partner_id, fixture_id, quantity, status, requested_by)
    select org, alloc, harbour, f, 1, 'confirmed', 'partner' from unnest(past_fix[2:5]) f;
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, northline, 'tickets', 'Matchday tickets', 60) returning id into alloc;
  insert into public.allocation_requests (organisation_id, allocation_id, partner_id, fixture_id, quantity, status, requested_by)
    select org, alloc, northline, f, 6, 'confirmed', 'partner' from unnest(past_fix[1:5]) f;
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, northline, 'experience', 'Player appearances', 4) returning id into alloc;
  insert into public.allocation_requests (organisation_id, allocation_id, partner_id, quantity, status, requested_by) values (org, alloc, northline, 1, 'confirmed', 'club');
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, brightwater, 'tickets', 'Matchday tickets', 40) returning id into alloc;
  insert into public.allocation_requests (organisation_id, allocation_id, partner_id, fixture_id, quantity, status, requested_by)
    select org, alloc, brightwater, f, 4, 'confirmed', 'partner' from unnest(past_fix[1:6]) f;
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, kestrel, 'tickets', 'Matchday tickets', 30);
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, kestrel, 'parking', 'Car parking passes', 38);
  insert into public.allocations (organisation_id, partner_id, kind, label, total) values (org, oakmill, 'tickets', 'Matchday tickets', 20);

  -- Proof: give the delivered items readable titles and a partner sign-off state
  update public.proof p set title = o.title, partner_status = case when random() < 0.7 then 'approved' else 'pending' end
    from public.obligations o where o.id = p.obligation_id and p.organisation_id = org;
  update public.proof p set partner_status = 'queried', partner_comment = 'Our board only appeared once in the second half. Can you check the playout log?'
    where p.id = (select p2.id from public.proof p2 join public.obligations o on o.id = p2.obligation_id
                  where p2.organisation_id = org and o.partner_id = northline and o.placement = 'led' limit 1);

  -- Playbooks
  insert into public.playbooks (organisation_id, name, description) values (org, 'Matchday takeover', 'A partner owns the matchday: LED, screens, social, half-time feature and hospitality.') returning id into pb;
  insert into public.playbook_steps (playbook_id, position, title, offset_days, owner, needs_proof) values
    (pb, 1, 'Agree takeover brief and objectives with the partner', -21, 'club', false),
    (pb, 2, 'Send artwork specs for LED, in-bowl and concourse', -18, 'club', false),
    (pb, 3, 'Upload all takeover artwork', -10, 'partner', false),
    (pb, 4, 'Check artwork against spec and send to screen suppliers', -7, 'club', false),
    (pb, 5, 'Confirm guest names for hospitality', -5, 'partner', false),
    (pb, 6, 'Brief stadium announcer and half-time feature', -2, 'club', false),
    (pb, 7, 'Matchday: deliver takeover and capture photos and video', 0, 'club', true),
    (pb, 8, 'Collect playout logs and social stats', 2, 'club', true),
    (pb, 9, 'Send recap report to the partner', 5, 'club', false);
  insert into public.activations (organisation_id, partner_id, fixture_id, playbook_id, title, activation_date, owner_name, status)
    values (org, harbour, next_fix, pb, 'Harbour Bank matchday takeover', next_sat, 'Sam Okafor', 'in_progress') returning id into act;
  insert into public.activation_steps (organisation_id, activation_id, position, title, due_date, owner, needs_proof, done_at, done_by)
    select org, act, s.position, s.title, next_sat + s.offset_days, s.owner, s.needs_proof,
           case when next_sat + s.offset_days < current_date then now() - interval '1 day' end,
           case when next_sat + s.offset_days < current_date then (case s.owner when 'club' then 'Sam Okafor' else 'Priya Shah' end) end
    from public.playbook_steps s where s.playbook_id = pb;

  insert into public.playbooks (organisation_id, name, description) values (org, 'Player appearance', 'A first-team player visits the partner for a store opening, staff event or content shoot.') returning id into pb;
  insert into public.playbook_steps (playbook_id, position, title, offset_days, owner, needs_proof) values
    (pb, 1, 'Agree date, location and run of show', -21, 'club', false),
    (pb, 2, 'Request player through first-team operations', -18, 'club', false),
    (pb, 3, 'Send venue details, contact and parking', -10, 'partner', false),
    (pb, 4, 'Confirm player and kit; send briefing pack', -5, 'club', false),
    (pb, 5, 'Approve social post copy', -2, 'partner', false),
    (pb, 6, 'On the day: attend, capture photos', 0, 'club', true),
    (pb, 7, 'Share photo selection with the partner', 2, 'club', false);
  insert into public.activations (organisation_id, partner_id, fixture_id, playbook_id, title, activation_date, owner_name, status)
    values (org, northline, null, pb, 'Northline staff day: player visit', next_sat + 12, 'Sam Okafor', 'planned') returning id into act;
  insert into public.activation_steps (organisation_id, activation_id, position, title, due_date, owner, needs_proof, done_at, done_by)
    select org, act, s.position, s.title, (next_sat + 12) + s.offset_days, s.owner, s.needs_proof,
           case when (next_sat + 12) + s.offset_days < current_date then now() - interval '2 days' end,
           case when (next_sat + 12) + s.offset_days < current_date then 'Sam Okafor' end
    from public.playbook_steps s where s.playbook_id = pb;

  insert into public.playbooks (organisation_id, name, description) values (org, 'Hospitality day', 'A partner hosts clients in hospitality: guest list, branding, gifts and follow-up.') returning id into pb;
  insert into public.playbook_steps (playbook_id, position, title, offset_days, owner, needs_proof) values
    (pb, 1, 'Confirm the hospitality package and seats', -21, 'club', false),
    (pb, 2, 'Send guest names and dietary requirements', -7, 'partner', false),
    (pb, 3, 'Brief hospitality team and print table cards', -3, 'club', false),
    (pb, 4, 'Branding up in the box', -1, 'club', true),
    (pb, 5, 'Host the day and take photos', 0, 'club', true),
    (pb, 6, 'Send thank-you and photos', 2, 'club', false);
  insert into public.activations (organisation_id, partner_id, fixture_id, playbook_id, title, activation_date, owner_name, status)
    values (org, kestrel, later_fix, pb, 'Kestrel Motors client hospitality', next_sat + 14, 'Sam Okafor', 'planned') returning id into act;
  insert into public.activation_steps (organisation_id, activation_id, position, title, due_date, owner, needs_proof)
    select org, act, s.position, s.title, (next_sat + 14) + s.offset_days, s.owner, s.needs_proof
    from public.playbook_steps s where s.playbook_id = pb;

  insert into public.playbooks (organisation_id, name, description) values (org, 'Social media campaign', 'A run of partner posts across club channels.') returning id into pb;
  insert into public.playbook_steps (playbook_id, position, title, offset_days, owner, needs_proof) values
    (pb, 1, 'Agree campaign concept and number of posts', -21, 'club', false),
    (pb, 2, 'Supply brand assets and key messages', -14, 'partner', false),
    (pb, 3, 'Create content and send for approval', -7, 'club', false),
    (pb, 4, 'Approve content', -4, 'partner', false),
    (pb, 5, 'Schedule posts', -1, 'club', false),
    (pb, 6, 'Campaign goes live', 0, 'club', true),
    (pb, 7, 'Send reach and engagement report', 14, 'club', true);

  insert into public.playbooks (organisation_id, name, description) values (org, 'Shirt or kit launch', 'Launch of new kit or a new shirt partner.') returning id into pb;
  insert into public.playbook_steps (playbook_id, position, title, offset_days, owner, needs_proof) values
    (pb, 1, 'Agree launch date and embargo', -42, 'club', false),
    (pb, 2, 'Approve kit mock-ups and logo placement', -35, 'partner', false),
    (pb, 3, 'Book photo and video shoot', -28, 'club', false),
    (pb, 4, 'Approve press release and quotes', -7, 'partner', false),
    (pb, 5, 'Launch day: publish content and press release', 0, 'club', true),
    (pb, 6, 'Send coverage report', 7, 'club', true);

  -- Inbox: three emails waiting to be processed
  insert into public.inbox_messages (organisation_id, partner_id, from_name, from_email, subject, body, received_at) values
    (org, null, 'EFL Commercial', 'commercial@efl.example', 'Matchday pack: League partner LED slots for next round',
     'Hi all,' || chr(10) || chr(10) || 'Please find the matchday requirements for the next round of fixtures. Clubs must run the League partner LED rotation (2 x 30 seconds per half) and show the League partner logo on the in-bowl screen at half-time.' || chr(10) || chr(10) ||
     'Artwork will be shared by Thursday. Please confirm compliance by uploading playout logs within 48 hours of the final whistle.' || chr(10) || chr(10) || 'Thanks,' || chr(10) || 'EFL Commercial Team',
     now() - interval '2 hours'),
    (org, harbour, 'Priya Shah', 'partnerships@harbourbank.example', 'Extra tickets for Saturday + new Christmas video',
     'Hi Sam,' || chr(10) || chr(10) || 'Hope you''re well. Could we get 6 more tickets for Saturday against Eastport? We''ve got a few clients who''d love to come along.' || chr(10) || chr(10) ||
     'Also, I''ve got a new 30-second Christmas video for the in-bowl screen. I''ll upload it through the hub this afternoon. Could it replace the current advert from Saturday?' || chr(10) || chr(10) || 'Thanks,' || chr(10) || 'Priya',
     now() - interval '50 minutes'),
    (org, kestrel, 'Dev Patel', 'events@kestrelmotors.example', 'Car display on the concourse',
     'Hi Sam,' || chr(10) || chr(10) || 'Just checking what time we can bring the car in on Saturday for the concourse display, and whether we need to send the registration in advance for security.' || chr(10) || chr(10) || 'Cheers,' || chr(10) || 'Dev',
     now() - interval '20 minutes');
end $$;
