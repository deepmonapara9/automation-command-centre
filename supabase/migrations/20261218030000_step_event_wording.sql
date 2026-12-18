-- A step that begins reads "Research started", not "Research running".
create or replace function engine_record_step(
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
      jsonb_build_object('message',
        coalesce(p_message, p_name || ' ' || case p_status when 'RUNNING' then 'started' else lower(p_status::text) end),
        'stepKey', p_key, 'attempt', p_attempt), now());
  end if;
end $$;
