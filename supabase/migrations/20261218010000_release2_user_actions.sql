-- Release 2, part 2: the actions a signed-in user can take.
--
-- Users can read their own rows, but every state change goes through one of the functions below.
-- Each one checks the caller with auth.uid(), changes state and appends its event in ONE transaction,
-- so a user can never forge an event, an approval or a run. Run, step and usage rows are written
-- only by the server (service role), once the run engine exists.

-- Columns the screens need that the first schema did not have.
alter table profiles add column default_approval_expiry_hours int not null default 24
  check (default_approval_expiry_hours between 1 and 168);
alter table automations add column template_id text;
alter table automation_runs add column summary text not null default '';
alter table execution_steps add column step_type text not null default '';
alter table content_drafts add column original_content text;

create function set_original_content() returns trigger language plpgsql set search_path = '' as $$
begin new.original_content := coalesce(new.original_content, new.content); return new; end $$;
create trigger drafts_original_content before insert on content_drafts
  for each row execute function set_original_content();

-- A user may change only these profile fields, never their id or email.
revoke update on profiles from authenticated;
grant update (name, timezone, default_approval_expiry_hours) on profiles to authenticated;

-- No direct writes: these policies are replaced by the functions below.
drop policy automations_insert on automations;
drop policy automations_update on automations;
drop policy versions_insert on automation_versions;
drop policy drafts_update on content_drafts;
drop policy approvals_update on approvals;

drop function decide_approval(uuid, approval_status, jsonb, text);

-- X counts every link as 23 characters. Emoji count as 1 here, so this errs lenient;
-- the publish step validates again before anything is posted.
create function x_length(t text) returns int language sql immutable set search_path = '' as $$
  select char_length(regexp_replace(t, 'https?://\S+', repeat('x', 23), 'g'))
$$;

-- The same checks as validateDraft in @acc/contracts. Returns the first problem, or null.
create function draft_problem(t text) returns text language plpgsql immutable set search_path = '' as $$
declare phrase text;
begin
  if btrim(coalesce(t, '')) = '' then return 'The post is empty.'; end if;
  if public.x_length(t) > 280 then
    return (public.x_length(t) - 280)::text || ' characters over the 280 limit.';
  end if;
  foreach phrase in array array['guaranteed', '100% safe', 'act now'] loop
    if position(phrase in lower(t)) > 0 then
      return 'Contains the banned phrase “' || phrase || '”.';
    end if;
  end loop;
  return null;
end $$;

-- ---------------------------------------------------------------------------------------------
-- Internal helpers: not callable by users.
-- ---------------------------------------------------------------------------------------------

create function private_cancel_run(p_run uuid, p_uid uuid, p_message text) returns void
language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs;
begin
  update public.automation_runs
     set status = 'CANCELLED', summary = p_message, completed_at = now(),
         duration_ms = case when started_at is not null
                            then (extract(epoch from (now() - started_at)) * 1000)::int end
   where id = p_run and user_id = p_uid and status in ('QUEUED', 'RUNNING', 'WAITING_APPROVAL')
  returning * into r;
  if r.id is null then return; end if;
  update public.execution_steps set status = 'SKIPPED' where run_id = r.id and status in ('RUNNING', 'PENDING');
  update public.approvals set status = 'REJECTED', note = 'Run cancelled.', reviewed_at = now()
   where run_id = r.id and status = 'PENDING';
  update public.content_drafts set status = 'REJECTED' where run_id = r.id and status = 'PENDING_APPROVAL';
  perform public.append_event(p_uid, r.automation_id, r.id, 'run.cancelled',
                              jsonb_build_object('message', p_message), now());
end $$;

create function private_expire_approval(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare a public.approvals; run public.automation_runs;
begin
  update public.approvals set status = 'EXPIRED'
   where id = p_id and status = 'PENDING' and expires_at <= now()
  returning * into a;
  if a.id is null then return; end if;
  update public.content_drafts set status = 'REJECTED' where id = a.draft_id and status = 'PENDING_APPROVAL';
  select * into run from public.automation_runs where id = a.run_id;
  perform public.append_event(a.user_id, run.automation_id, a.run_id, 'approval.expired',
                              jsonb_build_object('message', 'Approval expired. Nothing was published.',
                                                 'approvalId', a.id), now());
  perform public.private_cancel_run(a.run_id, a.user_id, 'Approval expired. Nothing was published.');
end $$;

revoke execute on function private_cancel_run(uuid, uuid, text) from public, anon, authenticated;
revoke execute on function private_expire_approval(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- Actions
-- ---------------------------------------------------------------------------------------------

create function create_automation(
  p_template text, p_name text, p_description text, p_trigger trigger_type,
  p_schedule jsonb, p_plan jsonb, p_next_run timestamptz
) returns automations language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.automations;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if btrim(coalesce(p_name, '')) = '' then raise exception 'Give the automation a name.' using errcode = '22023'; end if;
  if jsonb_typeof(p_plan -> 'steps') is distinct from 'array' then
    raise exception 'The plan has no steps.' using errcode = '22023';
  end if;
  -- A step that acts outside the product must follow an approval step, whatever proposed the plan.
  if jsonb_path_exists(p_plan, '$.steps[*] ? (@.type == "x.publish")')
     and not jsonb_path_exists(p_plan, '$.steps[*] ? (@.type == "approval.request")') then
    raise exception 'A step that publishes must follow an approval step.' using errcode = '22023';
  end if;

  insert into public.automations
    (user_id, name, description, status, trigger_type, schedule_config, next_run_at, active_version, template_id)
  values (uid, btrim(p_name), p_description, 'ACTIVE', p_trigger, p_schedule,
          case when p_trigger = 'SCHEDULE' then p_next_run end, 1, p_template)
  returning * into a;

  insert into public.automation_versions (automation_id, version, plan, approved_at)
  values (a.id, 1, p_plan, now());

  perform public.append_event(uid, a.id, null, 'automation.created',
                              jsonb_build_object('message', 'Created “' || a.name || '”'), now());
  perform public.append_event(uid, a.id, null, 'automation.activated',
                              jsonb_build_object('message', 'Activated “' || a.name || '”'), now());
  return a;
end $$;

create function set_automation_status(
  p_id uuid, p_action text, p_run_policy text default 'finish', p_next_run timestamptz default null
) returns automations language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.automations; r record;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into a from public.automations where id = p_id and user_id = uid for update;
  if a.id is null then raise exception 'Automation not found.' using errcode = 'P0002'; end if;

  if p_action = 'pause' then
    if a.status <> 'ACTIVE' then raise exception 'Only active automations can be paused.' using errcode = '22023'; end if;
    update public.automations set status = 'PAUSED', next_run_at = null where id = a.id returning * into a;
    perform public.append_event(uid, a.id, null, 'automation.paused',
      jsonb_build_object('message', 'Paused “' || a.name || '”', 'currentRun', p_run_policy), now());
    if p_run_policy = 'cancel' then
      for r in select id from public.automation_runs
                where automation_id = a.id and status in ('QUEUED', 'RUNNING', 'WAITING_APPROVAL') loop
        perform public.private_cancel_run(r.id, uid, 'Cancelled because the automation was paused.');
      end loop;
    end if;
  elsif p_action = 'resume' then
    if a.status <> 'PAUSED' then raise exception 'Only paused automations can be resumed.' using errcode = '22023'; end if;
    update public.automations
       set status = 'ACTIVE', next_run_at = case when trigger_type = 'SCHEDULE' then p_next_run end
     where id = a.id returning * into a;
    perform public.append_event(uid, a.id, null, 'automation.resumed',
      jsonb_build_object('message', 'Resumed “' || a.name || '”. Missed runs are not replayed.'), now());
  elsif p_action = 'archive' then
    if a.status = 'ARCHIVED' then raise exception 'Already archived.' using errcode = '22023'; end if;
    update public.automations set status = 'ARCHIVED', next_run_at = null where id = a.id returning * into a;
    perform public.append_event(uid, a.id, null, 'automation.archived',
      jsonb_build_object('message', 'Archived “' || a.name || '”. History is kept.'), now());
  else
    raise exception 'Unknown action.' using errcode = '22023';
  end if;
  return a;
end $$;

create function cancel_run(p_id uuid) returns automation_runs
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.automation_runs;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into r from public.automation_runs where id = p_id and user_id = uid for update;
  if r.id is null then raise exception 'Run not found.' using errcode = 'P0002'; end if;
  if r.status not in ('QUEUED', 'RUNNING', 'WAITING_APPROVAL') then
    raise exception 'This run has already finished.' using errcode = '22023';
  end if;
  perform public.private_cancel_run(r.id, uid, 'Cancelled by you.');
  select * into r from public.automation_runs where id = p_id;
  return r;
end $$;

-- Saves an edit to a pending draft. p_revision, when given, must match, or the edit is refused.
create function edit_draft(p_id uuid, p_text text, p_revision int default null)
returns content_drafts language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); d public.content_drafts; run public.automation_runs;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  perform public.expire_approvals();
  select * into d from public.content_drafts where id = p_id and user_id = uid for update;
  if d.id is null then raise exception 'Draft not found.' using errcode = 'P0002'; end if;
  if d.status <> 'PENDING_APPROVAL' then raise exception 'This draft can no longer be edited.' using errcode = '22023'; end if;
  if p_revision is not null and p_revision <> d.revision then
    raise exception 'The draft changed since you opened it.' using errcode = '40001';
  end if;
  if p_text = d.content then return d; end if;
  update public.content_drafts set content = p_text, revision = revision + 1 where id = d.id returning * into d;
  select * into run from public.automation_runs where id = d.run_id;
  perform public.append_event(uid, d.automation_id, d.run_id, 'draft.edited',
    jsonb_build_object('message', 'Draft edited (revision ' || d.revision || ')', 'draftId', d.id), now());
  return d;
end $$;

-- Approve or reject. Exactly one decision succeeds: the row is locked, then checked for PENDING
-- and unexpired. Returns {ok, ...} so the caller can tell settled, expired, stale and invalid apart.
create function decide_approval(
  p_id uuid, p_decision text, p_text text default null, p_revision int default null, p_note text default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.approvals; d public.content_drafts; run public.automation_runs; problem text;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'Unknown decision.' using errcode = '22023'; end if;

  select * into a from public.approvals where id = p_id and user_id = uid for update;
  if a.id is null then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'Approval not found.'); end if;
  if a.status = 'EXPIRED' then
    return jsonb_build_object('ok', false, 'error', 'expired', 'message', 'This approval has expired. Nothing was published.');
  end if;
  if a.status <> 'PENDING' then
    return jsonb_build_object('ok', false, 'error', 'settled', 'message', 'This approval has already been decided.');
  end if;
  if a.expires_at <= now() then
    perform public.private_expire_approval(a.id);
    return jsonb_build_object('ok', false, 'error', 'expired', 'message', 'This approval has expired. Nothing was published.');
  end if;

  select * into d from public.content_drafts where id = a.draft_id for update;
  select * into run from public.automation_runs where id = a.run_id;

  if p_decision = 'approve' then
    if p_revision is distinct from d.revision then
      return jsonb_build_object('ok', false, 'error', 'stale',
        'message', 'The draft changed since you opened it.', 'latest', to_jsonb(d));
    end if;
    problem := public.draft_problem(p_text);
    if problem is not null then
      return jsonb_build_object('ok', false, 'error', 'invalid', 'message', problem);
    end if;
    update public.content_drafts
       set content = p_text, status = 'APPROVED',
           revision = case when p_text <> content then revision + 1 else revision end
     where id = d.id returning * into d;
    update public.approvals
       set status = 'APPROVED', reviewed_at = now(),
           approved_action = jsonb_build_object('text', p_text, 'revision', d.revision)
     where id = a.id returning * into a;
    update public.execution_steps set status = 'COMPLETED', completed_at = now()
     where run_id = a.run_id and step_key = a.step_key and status = 'RUNNING';
    update public.automation_runs set status = 'RUNNING', summary = 'Approved. Ready to publish.'
     where id = a.run_id;
    perform public.append_event(uid, run.automation_id, a.run_id, 'approval.approved',
      jsonb_build_object('message', 'Approved an X post', 'approvalId', a.id), now());
  else
    update public.approvals set status = 'REJECTED', reviewed_at = now(), note = nullif(btrim(p_note), '')
     where id = a.id returning * into a;
    update public.content_drafts set status = 'REJECTED' where id = d.id;
    perform public.append_event(uid, run.automation_id, a.run_id, 'approval.rejected',
      jsonb_build_object('message', 'Rejected an X post' || coalesce(': ' || a.note, ''), 'approvalId', a.id), now());
    perform public.private_cancel_run(a.run_id, uid, 'Draft rejected' || coalesce(': ' || a.note, '.'));
  end if;
  return jsonb_build_object('ok', true, 'approval', to_jsonb(a));
end $$;

-- Settles this user's approvals whose time has passed. Called before reads, so an expired
-- approval is never shown as pending.
create function expire_approvals() returns int
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r record; n int := 0;
begin
  if uid is null then return 0; end if;
  for r in select id from public.approvals where user_id = uid and status = 'PENDING' and expires_at <= now() loop
    perform public.private_expire_approval(r.id);
    n := n + 1;
  end loop;
  return n;
end $$;

revoke execute on function
  create_automation(text, text, text, trigger_type, jsonb, jsonb, timestamptz),
  set_automation_status(uuid, text, text, timestamptz),
  cancel_run(uuid),
  edit_draft(uuid, text, int),
  decide_approval(uuid, text, text, int, text),
  expire_approvals(),
  x_length(text),
  draft_problem(text)
from public, anon;

grant execute on function
  create_automation(text, text, text, trigger_type, jsonb, jsonb, timestamptz),
  set_automation_status(uuid, text, text, timestamptz),
  cancel_run(uuid),
  edit_draft(uuid, text, int),
  decide_approval(uuid, text, text, int, text),
  expire_approvals()
to authenticated;
