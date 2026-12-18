-- Release 2, part 3: the run engine's database half.
--
-- A worker (the `worker` Edge Function) is woken every minute by pg_cron. It claims runs, executes the
-- plan's steps and records the results through the functions below. Each function changes state and
-- appends its event in ONE transaction. Only the service role can call the engine_* functions;
-- users get run_now and retry_run, which queue work for the worker.

create extension if not exists pg_cron;
create extension if not exists pg_net;

alter table automation_runs add column lease_until timestamptz;

-- Shared secret that proves a tick comes from this database's cron job. It lives in the vault.
do $$ begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'worker_secret') then
    perform vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
                                'worker_secret', 'Proves a worker tick came from this database');
  end if;
end $$;

create function engine_verify_secret(p text) returns boolean
language sql security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = 'worker_secret' and decrypted_secret = p)
$$;

-- Every engine function is for the service role only.
create function private_step_event(p_type text) returns text language sql immutable set search_path = '' as $$
  select case p_type when 'RUNNING' then 'step.started' when 'COMPLETED' then 'step.completed'
                     when 'FAILED' then 'step.failed' when 'SKIPPED' then 'step.skipped' end
$$;

create function engine_record_step(
  p_run uuid, p_key text, p_name text, p_type text, p_attempt int, p_status step_status,
  p_input jsonb, p_output jsonb, p_error jsonb, p_message text
) returns void language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs; ev text := public.private_step_event(p_status::text);
begin
  select * into r from public.automation_runs where id = p_run;
  insert into public.execution_steps (run_id, step_key, name, step_type, attempt, status, input, output, error, started_at, completed_at)
  values (p_run, p_key, p_name, p_type, p_attempt, p_status, p_input, p_output, p_error,
          case when p_status <> 'PENDING' then now() end,
          case when p_status in ('COMPLETED', 'FAILED', 'SKIPPED') then now() end)
  on conflict (run_id, step_key, attempt) do update set
    status = excluded.status,
    input = coalesce(excluded.input, public.execution_steps.input),
    output = coalesce(excluded.output, public.execution_steps.output),
    error = excluded.error,
    started_at = coalesce(public.execution_steps.started_at, excluded.started_at),
    completed_at = excluded.completed_at;
  if ev is not null then
    perform public.append_event(r.user_id, r.automation_id, p_run, ev,
      jsonb_build_object('message', coalesce(p_message, p_name || ' ' || lower(p_status::text)), 'stepKey', p_key, 'attempt', p_attempt), now());
  end if;
end $$;

create function engine_finish_run(p_run uuid, p_status run_status, p_summary text, p_error jsonb default null)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs;
begin
  update public.automation_runs
     set status = p_status, summary = p_summary, error = p_error, completed_at = now(), lease_until = null,
         duration_ms = case when started_at is not null then (extract(epoch from (now() - started_at)) * 1000)::int end
   where id = p_run returning * into r;
  perform public.append_event(r.user_id, r.automation_id, p_run,
    case p_status when 'COMPLETED' then 'run.completed' when 'FAILED' then 'run.failed' else 'run.cancelled' end,
    jsonb_build_object('message', p_summary, 'code', p_error ->> 'code'), now());
end $$;

create function engine_due_automations() returns setof automations
language sql security definer set search_path = '' as $$
  select * from public.automations
   where status = 'ACTIVE' and trigger_type = 'SCHEDULE' and next_run_at is not null and next_run_at <= now()
   order by next_run_at limit 25
$$;

-- One run per scheduled time. The key makes a second tick for the same time a no-op, and only one
-- run of an automation is active at a time: a second is recorded as cancelled, with the reason.
create function engine_enqueue_scheduled(p_automation uuid, p_scheduled timestamptz, p_next timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.automations; v public.automation_versions; rid uuid; busy boolean;
begin
  select * into a from public.automations where id = p_automation for update;
  if a.id is null or a.status <> 'ACTIVE' or a.next_run_at is null or a.next_run_at > now() then return null; end if;
  select * into v from public.automation_versions where automation_id = a.id and version = a.active_version;
  select exists (select 1 from public.automation_runs where automation_id = a.id
                  and status in ('QUEUED', 'RUNNING', 'WAITING_APPROVAL')) into busy;
  insert into public.automation_runs (user_id, automation_id, version_id, triggered_by, idempotency_key, status, summary, completed_at)
  values (a.user_id, a.id, v.id, 'SCHEDULE', 'sched:' || a.id || ':' || extract(epoch from p_scheduled)::bigint,
          case when busy then 'CANCELLED'::public.run_status else 'QUEUED' end,
          case when busy then 'Cancelled: another run of this automation is already active.' else 'Queued to start.' end,
          case when busy then now() end)
  on conflict (idempotency_key) do nothing returning id into rid;
  update public.automations set next_run_at = p_next where id = a.id;
  if rid is not null then
    perform public.append_event(a.user_id, a.id, rid, 'run.queued', jsonb_build_object('message', 'Run queued'), now());
    if busy then
      perform public.append_event(a.user_id, a.id, rid, 'run.cancelled',
        jsonb_build_object('message', 'Cancelled: another run of this automation is already active.'), now());
    end if;
  end if;
  return rid;
end $$;

-- Claims runs for one worker: queued runs, and running runs whose lease has lapsed (or was released
-- by an approval). Skips rows another worker holds.
create function engine_claim_runs(p_limit int default 5) returns setof automation_runs
language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs; first_start boolean;
begin
  for r in
    select * from public.automation_runs
     where status = 'QUEUED' or (status = 'RUNNING' and (lease_until is null or lease_until < now()))
     order by created_at limit p_limit for update skip locked
  loop
    first_start := r.started_at is null;
    update public.automation_runs
       set status = 'RUNNING', started_at = coalesce(started_at, now()), lease_until = now() + interval '5 minutes',
           summary = case when first_start then 'Running.' else summary end
     where id = r.id returning * into r;
    if first_start then
      perform public.append_event(r.user_id, r.automation_id, r.id, 'run.started', jsonb_build_object('message', 'Run started'), now());
    end if;
    return next r;
  end loop;
end $$;

-- Saves the draft and its approval, and parks the run until the person decides.
create function engine_create_approval(p_run uuid, p_step_key text, p_text text, p_proposed jsonb, p_expires timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs; did uuid; aid uuid;
begin
  select * into r from public.automation_runs where id = p_run for update;
  insert into public.content_drafts (user_id, automation_id, run_id, platform, content, status)
  values (r.user_id, r.automation_id, p_run, 'x', p_text, 'PENDING_APPROVAL') returning id into did;
  insert into public.approvals (user_id, run_id, draft_id, step_key, proposed_action, expires_at)
  values (r.user_id, p_run, did, p_step_key, p_proposed, p_expires) returning id into aid;
  perform public.engine_record_step(p_run, p_step_key, 'Approval', 'approval.request',
    coalesce((select max(attempt) from public.execution_steps where run_id = p_run and step_key = p_step_key), 1),
    'RUNNING', null, null, null, 'Approval started');
  update public.automation_runs set status = 'WAITING_APPROVAL', lease_until = null,
         summary = 'Draft ready. Waiting for your approval.' where id = p_run;
  perform public.append_event(r.user_id, r.automation_id, p_run, 'approval.requested',
    jsonb_build_object('message', 'Approval requested for an X post', 'approvalId', aid), now());
  return aid;
end $$;

-- Only one worker can move an approved draft to PUBLISHING. Returns false if someone already has.
create function engine_begin_publish(p_draft uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.content_drafts set status = 'PUBLISHING', publish_key = 'pub:' || id
   where id = p_draft and status = 'APPROVED' and publish_key is null;
  get diagnostics n = row_count;
  return n = 1;
end $$;

-- Keeps the approved draft, records why nothing was posted, and fails the run so it can be retried.
create function engine_publish_failed(p_run uuid, p_draft uuid, p_code text, p_message text, p_attempt int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.content_drafts set status = 'PUBLISH_FAILED', publish_key = null where id = p_draft;
  perform public.engine_record_step(p_run, 'publish', 'Publish', 'x.publish', p_attempt, 'FAILED', null, null,
    jsonb_build_object('code', p_code, 'message', p_message), 'Publish failed: ' || p_message);
  perform public.engine_finish_run(p_run, 'FAILED', 'Publishing failed: ' || p_message,
    jsonb_build_object('stepKey', 'publish', 'code', p_code, 'message', p_message));
end $$;

revoke execute on function
  private_step_event(text),
  engine_verify_secret(text),
  engine_record_step(uuid, text, text, text, int, step_status, jsonb, jsonb, jsonb, text),
  engine_finish_run(uuid, run_status, text, jsonb),
  engine_due_automations(),
  engine_enqueue_scheduled(uuid, timestamptz, timestamptz),
  engine_claim_runs(int),
  engine_create_approval(uuid, text, text, jsonb, timestamptz),
  engine_begin_publish(uuid),
  engine_publish_failed(uuid, uuid, text, text, int)
from public, anon, authenticated;
grant execute on function
  engine_verify_secret(text),
  engine_record_step(uuid, text, text, text, int, step_status, jsonb, jsonb, jsonb, text),
  engine_finish_run(uuid, run_status, text, jsonb),
  engine_due_automations(),
  engine_enqueue_scheduled(uuid, timestamptz, timestamptz),
  engine_claim_runs(int),
  engine_create_approval(uuid, text, text, jsonb, timestamptz),
  engine_begin_publish(uuid),
  engine_publish_failed(uuid, uuid, text, text, int)
to service_role;

-- ---------------------------------------------------------------------------------------------
-- User actions that queue work for the worker.
-- ---------------------------------------------------------------------------------------------

create function run_now(p_automation uuid, p_key text) returns automation_runs
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.automations; v public.automation_versions; r public.automation_runs; busy boolean;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into a from public.automations where id = p_automation and user_id = uid for update;
  if a.id is null then raise exception 'Automation not found.' using errcode = 'P0002'; end if;
  if a.status not in ('ACTIVE', 'PAUSED') then raise exception 'Activate the automation before running it.' using errcode = '22023'; end if;
  select * into r from public.automation_runs where idempotency_key = 'manual:' || p_key and user_id = uid;
  if r.id is not null then return r; end if;
  select * into v from public.automation_versions where automation_id = a.id and version = a.active_version;
  select exists (select 1 from public.automation_runs where automation_id = a.id
                  and status in ('QUEUED', 'RUNNING', 'WAITING_APPROVAL')) into busy;
  insert into public.automation_runs (user_id, automation_id, version_id, triggered_by, idempotency_key, status, summary, completed_at)
  values (uid, a.id, v.id, 'MANUAL', 'manual:' || p_key,
          case when busy then 'CANCELLED'::public.run_status else 'QUEUED' end,
          case when busy then 'Cancelled: another run of this automation is already active.' else 'Queued. It starts within a minute.' end,
          case when busy then now() end)
  returning * into r;
  perform public.append_event(uid, a.id, r.id, 'run.queued', jsonb_build_object('message', 'Run queued'), now());
  if busy then
    perform public.append_event(uid, a.id, r.id, 'run.cancelled',
      jsonb_build_object('message', 'Cancelled: another run of this automation is already active.'), now());
  end if;
  return r;
end $$;

-- Retries from the failed step. Earlier steps keep their results and are not repeated.
create function retry_run(p_run uuid) returns automation_runs
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); r public.automation_runs; f public.execution_steps;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into r from public.automation_runs where id = p_run and user_id = uid for update;
  if r.id is null then raise exception 'Run not found.' using errcode = 'P0002'; end if;
  if r.status <> 'FAILED' then raise exception 'Only failed runs can be retried.' using errcode = '22023'; end if;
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

revoke execute on function run_now(uuid, text), retry_run(uuid) from public, anon;
grant execute on function run_now(uuid, text), retry_run(uuid) to authenticated;

-- Wake the worker every minute.
select cron.schedule('worker-tick', '* * * * *', $job$
  select net.http_post(
    url := 'https://vmwrtnpmknpxgxetbeyv.supabase.co/functions/v1/worker',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'worker_secret')),
    body := '{}'::jsonb,
    timeout_milliseconds := 120000);
$job$);
