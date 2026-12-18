-- Monthly spending limit. Spend is the sum of usage_records for the calendar month in the person's own
-- time zone. A limit of null means no limit; 0 stops everything that costs money.

alter table profiles add column monthly_limit_usd numeric(10,2) check (monthly_limit_usd is null or (monthly_limit_usd >= 0 and monthly_limit_usd <= 100000));
grant update (monthly_limit_usd) on profiles to authenticated;

create function private_month_spent(p_user uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce(sum(u.cost_usd), 0)::numeric
    from public.usage_records u
    join public.profiles p on p.id = p_user
   where u.user_id = p_user
     and u.created_at >= date_trunc('month', now() at time zone p.timezone) at time zone p.timezone
$$;

-- Would spending p_extra more go past the limit? False when there is no limit.
create function engine_over_limit(p_user uuid, p_extra numeric default 0) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(p.monthly_limit_usd is not null
                  and public.private_month_spent(p_user) + p_extra > p.monthly_limit_usd, false)
    from public.profiles p where p.id = p_user
$$;

-- What the signed-in person has spent this month, for the screens.
create function my_spend() returns table (month_start timestamptz, spent_usd numeric, limit_usd numeric)
language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); p public.profiles;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into p from public.profiles where id = uid;
  return query select date_trunc('month', now() at time zone p.timezone) at time zone p.timezone,
                      public.private_month_spent(uid), p.monthly_limit_usd;
end $$;

revoke execute on function private_month_spent(uuid), engine_over_limit(uuid, numeric), my_spend() from public, anon, authenticated;
grant execute on function engine_over_limit(uuid, numeric) to service_role;
grant execute on function my_spend() to authenticated;

-- Scheduled runs: a run that would start while the limit is reached is recorded as cancelled, with the reason.
create or replace function engine_enqueue_scheduled(p_automation uuid, p_scheduled timestamptz, p_next timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a public.automations; v public.automation_versions; rid uuid; busy boolean; capped boolean; why text;
begin
  select * into a from public.automations where id = p_automation for update;
  if a.id is null or a.status <> 'ACTIVE' or a.next_run_at is null or a.next_run_at > now() then return null; end if;
  select * into v from public.automation_versions where automation_id = a.id and version = a.active_version;
  select exists (select 1 from public.automation_runs where automation_id = a.id
                  and status in ('QUEUED', 'RUNNING', 'WAITING_APPROVAL')) into busy;
  capped := exists (
    select 1 from public.profiles p where p.id = a.user_id and p.monthly_limit_usd is not null
       and public.private_month_spent(a.user_id) >= p.monthly_limit_usd);
  why := case when capped then 'Cancelled: the monthly spending limit is reached. Raise it in Settings to run again.'
              when busy then 'Cancelled: another run of this automation is already active.' end;
  insert into public.automation_runs (user_id, automation_id, version_id, triggered_by, idempotency_key, status, summary, completed_at)
  values (a.user_id, a.id, v.id, 'SCHEDULE', 'sched:' || a.id || ':' || extract(epoch from p_scheduled)::bigint,
          case when why is not null then 'CANCELLED'::public.run_status else 'QUEUED' end,
          coalesce(why, 'Queued to start.'),
          case when why is not null then now() end)
  on conflict (idempotency_key) do nothing returning id into rid;
  update public.automations set next_run_at = p_next where id = a.id;
  if rid is not null then
    perform public.append_event(a.user_id, a.id, rid, 'run.queued', jsonb_build_object('message', 'Run queued'), now());
    if why is not null then
      perform public.append_event(a.user_id, a.id, rid, 'run.cancelled', jsonb_build_object('message', why), now());
    end if;
  end if;
  return rid;
end $$;

create or replace function run_now(p_automation uuid, p_key text) returns automation_runs
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.automations; v public.automation_versions; r public.automation_runs;
        busy boolean; capped boolean; why text;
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
  capped := exists (select 1 from public.profiles p where p.id = uid and p.monthly_limit_usd is not null
                      and public.private_month_spent(uid) >= p.monthly_limit_usd);
  why := case when capped then 'Cancelled: the monthly spending limit is reached. Raise it in Settings to run again.'
              when busy then 'Cancelled: another run of this automation is already active.' end;
  insert into public.automation_runs (user_id, automation_id, version_id, triggered_by, idempotency_key, status, summary, completed_at)
  values (uid, a.id, v.id, 'MANUAL', 'manual:' || p_key,
          case when why is not null then 'CANCELLED'::public.run_status else 'QUEUED' end,
          coalesce(why, 'Queued. It starts within a minute.'),
          case when why is not null then now() end)
  returning * into r;
  perform public.append_event(uid, a.id, r.id, 'run.queued', jsonb_build_object('message', 'Run queued'), now());
  if why is not null then
    perform public.append_event(uid, a.id, r.id, 'run.cancelled', jsonb_build_object('message', why), now());
  end if;
  return r;
end $$;
