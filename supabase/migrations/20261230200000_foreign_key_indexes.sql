-- Indexes for every foreign key that didn't have one (Supabase performance advisor),
-- plus two tidy-ups the advisor flagged.

create index if not exists activation_steps_org_idx          on public.activation_steps (organisation_id);
create index if not exists activations_fixture_idx           on public.activations (fixture_id);
create index if not exists activations_partner_idx           on public.activations (partner_id);
create index if not exists activations_playbook_idx          on public.activations (playbook_id);
create index if not exists allocation_requests_fixture_idx   on public.allocation_requests (fixture_id);
create index if not exists allocation_requests_org_idx       on public.allocation_requests (organisation_id);
create index if not exists allocation_requests_partner_idx   on public.allocation_requests (partner_id);
create index if not exists allocations_org_idx               on public.allocations (organisation_id);
create index if not exists assets_replaces_idx               on public.assets (replaces_asset_id);
create index if not exists assets_upload_link_idx            on public.assets (upload_link_id);
create index if not exists inbox_actions_fixture_idx         on public.inbox_actions (fixture_id);
create index if not exists inbox_actions_org_idx             on public.inbox_actions (organisation_id);
create index if not exists inbox_actions_partner_idx         on public.inbox_actions (partner_id);
create index if not exists inbox_messages_partner_idx        on public.inbox_messages (partner_id);
create index if not exists invites_org_idx                   on public.invites (organisation_id);
create index if not exists obligations_asset_idx             on public.obligations (asset_id);
create index if not exists obligations_fixture_idx           on public.obligations (fixture_id);
create index if not exists playbook_steps_playbook_idx       on public.playbook_steps (playbook_id);
create index if not exists playbooks_org_idx                 on public.playbooks (organisation_id);
create index if not exists proof_org_idx                     on public.proof (organisation_id);
create index if not exists upload_links_partner_idx          on public.upload_links (partner_id);

-- Same index twice on obligations: keep the original.
drop index if exists public.obligations_org_due_idx;

-- playbook_steps had two policies that both allowed reading; split writes into their own policies.
drop policy if exists "editors change playbook_steps" on public.playbook_steps;
create policy "editors insert playbook_steps" on public.playbook_steps for insert to authenticated
  with check (exists (select 1 from public.playbooks p where p.id = playbook_id and public.can_edit(p.organisation_id)));
create policy "editors update playbook_steps" on public.playbook_steps for update to authenticated
  using (exists (select 1 from public.playbooks p where p.id = playbook_id and public.can_edit(p.organisation_id)))
  with check (exists (select 1 from public.playbooks p where p.id = playbook_id and public.can_edit(p.organisation_id)));
create policy "editors delete playbook_steps" on public.playbook_steps for delete to authenticated
  using (exists (select 1 from public.playbooks p where p.id = playbook_id and public.can_edit(p.organisation_id)));
