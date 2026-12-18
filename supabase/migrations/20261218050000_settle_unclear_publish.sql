-- When X does not say whether a post went out, the run fails as PUBLISH_UNKNOWN and nothing retries on its own.
-- A person checks the account and says what they found. These two functions are the only way forward.

-- A plain retry is refused while a post might be live: posting again could make a duplicate.
create or replace function retry_run(p_run uuid) returns automation_runs
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.automation_runs; f public.execution_steps;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into r from public.automation_runs where id = p_run and user_id = uid for update;
  if r.id is null then raise exception 'Run not found.' using errcode = 'P0002'; end if;
  if r.status <> 'FAILED' then raise exception 'Only failed runs can be retried.' using errcode = '22023'; end if;
  if exists (select 1 from public.content_drafts where run_id = r.id and status = 'PUBLISH_UNKNOWN') then
    raise exception 'The post may already be live. Check X and say what you found before retrying.' using errcode = '22023';
  end if;
  select * into f from public.execution_steps where run_id = r.id and status = 'FAILED' order by attempt desc, created_at desc limit 1;
  if f.id is null then raise exception 'No failed step to retry.' using errcode = '22023'; end if;
  insert into public.execution_steps (run_id, step_key, name, step_type, attempt, status)
  values (r.id, f.step_key, f.name, f.step_type, f.attempt + 1, 'PENDING');
  update public.content_drafts set status = 'APPROVED' where run_id = r.id and status = 'PUBLISH_FAILED';
  update public.automation_runs set status = 'QUEUED', error = null, completed_at = null, duration_ms = null,
         lease_until = null, summary = 'Retrying from the failed step.' where id = r.id returning * into r;
  perform public.append_event(uid, r.automation_id, r.id, 'run.queued',
    jsonb_build_object('message', 'Retry queued from “' || f.step_key || '”. Earlier work is reused.'), now());
  return r;
end $$;

-- p_outcome 'posted': the person saw it on X. 'not_posted': they looked and it is not there.
create function resolve_publish(p_run uuid, p_outcome text, p_url text default null) returns automation_runs
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.automation_runs; d public.content_drafts; f public.execution_steps; pid text;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if p_outcome not in ('posted', 'not_posted') then raise exception 'Unknown answer.' using errcode = '22023'; end if;
  select * into r from public.automation_runs where id = p_run and user_id = uid for update;
  if r.id is null then raise exception 'Run not found.' using errcode = 'P0002'; end if;
  select * into d from public.content_drafts where run_id = r.id and user_id = uid and status = 'PUBLISH_UNKNOWN' for update;
  if d.id is null then raise exception 'There is no unclear post to settle for this run.' using errcode = '22023'; end if;
  select * into f from public.execution_steps where run_id = r.id and step_key = 'publish' order by attempt desc limit 1;

  if p_outcome = 'posted' then
    if nullif(btrim(p_url), '') is not null and p_url !~ '^https://(x|twitter)\.com/[A-Za-z0-9_]+/status/[0-9]+' then
      raise exception 'Paste the post link from X (it contains /status/), or leave it empty.' using errcode = '22023';
    end if;
    pid := substring(p_url from '/status/([0-9]+)');
    update public.content_drafts
       set status = 'PUBLISHED', published_post_id = pid, published_url = nullif(btrim(p_url), ''), published_at = now()
     where id = d.id;
    insert into public.usage_records (user_id, run_id, provider, model, cost_usd)
    values (uid, r.id, 'x', 'create-post', case when d.content ~ 'https?://\S+' then 0.2 else 0.015 end);
    update public.execution_steps
       set status = 'COMPLETED', error = null, completed_at = now(),
           output = jsonb_build_object('confirmedByYou', true, 'url', nullif(btrim(p_url), ''))
     where id = f.id;
    perform public.append_event(uid, r.automation_id, r.id, 'step.completed',
      jsonb_build_object('message', 'You confirmed the post went out', 'stepKey', 'publish'), now());
    perform public.engine_finish_run(r.id, 'COMPLETED', 'Published after approval (confirmed by you).');
  else
    -- Not posted: the draft can be published again with the normal Retry.
    update public.content_drafts set status = 'PUBLISH_FAILED', publish_key = null where id = d.id;
    update public.automation_runs
       set summary = 'You confirmed the post did not go out. Retry to publish it.',
           error = jsonb_build_object('stepKey', 'publish', 'code', 'PUBLISH_NOT_POSTED',
                     'message', 'You confirmed the post did not go out. Retry to publish it.')
     where id = r.id;
    perform public.append_event(uid, r.automation_id, r.id, 'step.failed',
      jsonb_build_object('message', 'You confirmed the post did not go out. It can be retried.', 'stepKey', 'publish'), now());
  end if;
  select * into r from public.automation_runs where id = p_run;
  return r;
end $$;

revoke execute on function resolve_publish(uuid, text, text) from public, anon;
grant execute on function resolve_publish(uuid, text, text) to authenticated;
