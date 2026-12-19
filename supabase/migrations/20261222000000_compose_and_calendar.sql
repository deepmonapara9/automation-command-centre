-- Write a post yourself, and move scheduled posts around.
--
-- A post you write runs through the same engine as a drafted one, so it gets the same spending
-- limit, the same publish-once protection and the same record. The difference is that you are
-- the author: pressing "Post" is the approval, so the draft and its approval are saved already
-- approved and the run starts at the publish step. The posts live under one hidden automation,
-- "Posts I write" (template tpl-compose), which is kept out of the automations list.

create function compose_post(p_text text, p_publish_at timestamptz default null, p_key text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.automations; v public.automation_versions; r public.automation_runs;
        did uuid; aid uuid; problem text; later boolean; tz text; plan jsonb; k text := coalesce(p_key, gen_random_uuid()::text);
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  problem := public.draft_problem(p_text);
  if problem is not null then raise exception '%', problem using errcode = '22023'; end if;
  if p_publish_at is not null and (p_publish_at < now() - interval '1 minute' or p_publish_at > now() + interval '7 days') then
    raise exception 'Pick a time from now to 7 days ahead.' using errcode = '22023';
  end if;
  later := p_publish_at is not null and p_publish_at > now() + interval '1 minute';

  -- Same key, same post: pressing the button twice does not post twice.
  select * into r from public.automation_runs where idempotency_key = 'compose:' || k and user_id = uid;
  if r.id is not null then
    return jsonb_build_object('runId', r.id);
  end if;

  select * into a from public.automations where user_id = uid and template_id = 'tpl-compose' for update;
  if a.id is null then
    plan := jsonb_build_object('version', 1, 'trigger', jsonb_build_object('type', 'MANUAL'), 'steps', jsonb_build_array(
      jsonb_build_object('key', 'approve', 'type', 'approval.request'),
      jsonb_build_object('key', 'publish', 'type', 'x.publish', 'needs', jsonb_build_array('approve'))));
    insert into public.automations (user_id, name, description, status, trigger_type, active_version, template_id)
    values (uid, 'Posts I write', 'Posts you wrote yourself.', 'ACTIVE', 'MANUAL', 1, 'tpl-compose')
    returning * into a;
    insert into public.automation_versions (automation_id, version, plan, approved_at) values (a.id, 1, plan, now());
  end if;
  select * into v from public.automation_versions where automation_id = a.id and version = a.active_version;

  select timezone into tz from public.profiles where id = uid;
  insert into public.automation_runs (user_id, automation_id, version_id, triggered_by, idempotency_key, status, summary)
  values (uid, a.id, v.id, 'MANUAL', 'compose:' || k, 'QUEUED',
          case when later then 'Written by you. Scheduled to post at ' || to_char(p_publish_at at time zone coalesce(tz, 'UTC'), 'DD Mon HH24:MI') || '.'
               else 'Written by you. Posting within a minute.' end)
  returning * into r;

  insert into public.content_drafts (user_id, automation_id, run_id, platform, content, status)
  values (uid, a.id, r.id, 'x', btrim(p_text), 'APPROVED') returning id into did;
  insert into public.approvals (user_id, run_id, draft_id, step_key, status, proposed_action, approved_action,
                                reviewed_at, expires_at, publish_after)
  values (uid, r.id, did, 'approve', 'APPROVED',
          jsonb_build_object('action', 'Publish a post to X', 'provider', 'written by you'),
          jsonb_build_object('text', btrim(p_text), 'revision', 1),
          now(), now() + interval '7 days', case when later then p_publish_at end)
  returning id into aid;
  insert into public.execution_steps (run_id, step_key, name, step_type, attempt, status, output, started_at, completed_at)
  values (r.id, 'approve', 'Approval', 'approval.request', 1, 'COMPLETED',
          jsonb_build_object('note', 'You wrote this post and chose to publish it.'), now(), now());

  perform public.append_event(uid, a.id, r.id, 'run.queued', jsonb_build_object('message', 'Post written by you'), now());
  perform public.append_event(uid, a.id, r.id, 'approval.approved',
    jsonb_build_object('message', case when later then 'You wrote an X post, to be posted later' else 'You wrote an X post' end,
                       'approvalId', aid), now());
  return jsonb_build_object('runId', r.id, 'approvalId', aid);
end $$;
revoke execute on function compose_post(text, timestamptz, text) from public, anon;
grant execute on function compose_post(text, timestamptz, text) to authenticated;

-- Moves a post that is approved and waiting for its time. Only before it has been sent to X.
create function reschedule_post(p_approval uuid, p_publish_at timestamptz) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.approvals; d public.content_drafts; run public.automation_runs;
        later boolean; tz text;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if p_publish_at is null or p_publish_at < now() - interval '1 minute' or p_publish_at > now() + interval '7 days' then
    raise exception 'Pick a time from now to 7 days ahead.' using errcode = '22023';
  end if;
  select * into a from public.approvals where id = p_approval and user_id = uid for update;
  if a.id is null then raise exception 'Post not found.' using errcode = 'P0002'; end if;
  select * into d from public.content_drafts where id = a.draft_id for update;
  select * into run from public.automation_runs where id = a.run_id for update;
  if a.status <> 'APPROVED' or d.status <> 'APPROVED' or run.status not in ('QUEUED', 'RUNNING') then
    raise exception 'This post is no longer waiting. It cannot be moved.' using errcode = '22023';
  end if;
  later := p_publish_at > now() + interval '1 minute';
  select timezone into tz from public.profiles where id = uid;
  update public.approvals set publish_after = case when later then p_publish_at end where id = a.id;
  update public.automation_runs
     set lease_until = case when later and status = 'RUNNING' then p_publish_at end,
         summary = case when later then 'Scheduled to post at ' || to_char(p_publish_at at time zone coalesce(tz, 'UTC'), 'DD Mon HH24:MI') || '.'
                        else 'Approved. Ready to publish.' end
   where id = run.id;
  perform public.append_event(uid, run.automation_id, run.id, 'approval.rescheduled',
    jsonb_build_object('message', case when later then 'Moved the post to a new time' else 'Set the post to go now' end,
                       'approvalId', a.id), now());
  return jsonb_build_object('ok', true);
end $$;
revoke execute on function reschedule_post(uuid, timestamptz) from public, anon;
grant execute on function reschedule_post(uuid, timestamptz) to authenticated;
