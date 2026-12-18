-- Push notifications: a person's devices, what to tell them about, and a queue the worker sends from.
-- The VAPID key pair is made by the worker on its first run and kept in the vault. The private half
-- never leaves the server.

alter table profiles
  add column notify_approvals boolean not null default true,
  add column notify_failures boolean not null default true;
grant update (notify_approvals, notify_failures) on profiles to authenticated;

create table push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and length(endpoint) <= 1000),
  p256dh text not null check (length(p256dh) between 80 and 100),
  auth text not null check (length(auth) between 20 and 30),
  user_agent text check (length(user_agent) <= 300),
  created_at timestamptz not null default now()
);
create index push_subscriptions_user_idx on push_subscriptions (user_id);
alter table push_subscriptions enable row level security;
create policy push_subscriptions_select on push_subscriptions for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on push_subscriptions from authenticated, anon;

create table push_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  kind text not null check (kind in ('approval', 'failure')),
  title text not null,
  body text not null,
  url text not null,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index push_outbox_pending_idx on push_outbox (created_at) where sent_at is null;
alter table push_outbox enable row level security;
revoke all on push_outbox from authenticated, anon;

-- ---------------------------------------------------------------------------------------------
-- What the browser needs.
-- ---------------------------------------------------------------------------------------------

create function push_public_key() returns text language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public'
$$;

create function save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_ua text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (uid, p_endpoint, p_p256dh, p_auth, left(p_ua, 300))
  on conflict (endpoint) do update set user_id = uid, p256dh = excluded.p256dh, auth = excluded.auth, user_agent = excluded.user_agent;
end $$;

create function remove_push_subscription(p_endpoint text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid();
end $$;

revoke execute on function push_public_key(), save_push_subscription(text, text, text, text), remove_push_subscription(text) from public, anon;
grant execute on function push_public_key(), save_push_subscription(text, text, text, text), remove_push_subscription(text) to authenticated;

-- ---------------------------------------------------------------------------------------------
-- What gets queued: an approval that needs a person, and a run that failed.
-- ---------------------------------------------------------------------------------------------

create function private_queue_push(p_user uuid, p_kind text, p_title text, p_body text, p_url text) returns void
language plpgsql security definer set search_path = '' as $$
declare wants boolean;
begin
  select case p_kind when 'approval' then notify_approvals else notify_failures end into wants
    from public.profiles where id = p_user;
  if coalesce(wants, false) and exists (select 1 from public.push_subscriptions where user_id = p_user) then
    insert into public.push_outbox (user_id, kind, title, body, url) values (p_user, p_kind, p_title, p_body, p_url);
  end if;
end $$;

create function private_push_on_approval() returns trigger language plpgsql security definer set search_path = '' as $$
declare nm text;
begin
  if new.status = 'PENDING' then
    select a.name into nm from public.automation_runs r join public.automations a on a.id = r.automation_id where r.id = new.run_id;
    perform public.private_queue_push(new.user_id, 'approval', 'Approval waiting',
      coalesce(nm, 'An automation') || ' has a draft for you to review.', '/approvals?id=' || new.id);
  end if;
  return new;
end $$;
create trigger push_on_approval after insert on approvals for each row execute function private_push_on_approval();

create function private_push_on_run_failed() returns trigger language plpgsql security definer set search_path = '' as $$
declare nm text;
begin
  if new.status = 'FAILED' and old.status is distinct from 'FAILED' then
    select name into nm from public.automations where id = new.automation_id;
    perform public.private_queue_push(new.user_id, 'failure', 'Run failed',
      coalesce(nm, 'An automation') || ': ' || left(coalesce(new.summary, 'The run failed.'), 120), '/executions?run=' || new.id);
  end if;
  return new;
end $$;
create trigger push_on_run_failed after update of status on automation_runs for each row execute function private_push_on_run_failed();

revoke execute on function private_queue_push(uuid, text, text, text, text), private_push_on_approval(), private_push_on_run_failed() from public, anon, authenticated;

-- ---------------------------------------------------------------------------------------------
-- For the worker only.
-- ---------------------------------------------------------------------------------------------

create function engine_get_vapid() returns jsonb language sql security definer set search_path = '' as $$
  select case when exists (select 1 from vault.decrypted_secrets where name = 'vapid_private')
         then jsonb_build_object(
           'public', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_public'),
           'private', (select decrypted_secret from vault.decrypted_secrets where name = 'vapid_private')) end
$$;

create function engine_set_vapid(p_public text, p_private text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'vapid_private') then
    perform vault.create_secret(p_public, 'vapid_public', 'Public half of the web push key');
    perform vault.create_secret(p_private, 'vapid_private', 'Private half of the web push key');
  end if;
end $$;

-- Takes the next queued notifications, marks them sent, and returns them with the devices to tell.
create function engine_claim_push(p_limit int default 20) returns jsonb language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  delete from public.push_outbox where sent_at < now() - interval '7 days';
  with picked as (
    select id from public.push_outbox where sent_at is null order by created_at limit p_limit for update skip locked
  ), upd as (
    update public.push_outbox o set sent_at = now() from picked p where o.id = p.id returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', u.id, 'kind', u.kind, 'title', u.title, 'body', u.body, 'url', u.url,
    'subs', (select coalesce(jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth)), '[]'::jsonb)
               from public.push_subscriptions s where s.user_id = u.user_id))), '[]'::jsonb)
    into out from upd u;
  return out;
end $$;

create function engine_drop_push(p_endpoint text) returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint
$$;

revoke execute on function engine_get_vapid(), engine_set_vapid(text, text), engine_claim_push(int), engine_drop_push(text) from public, anon, authenticated;
grant execute on function engine_get_vapid(), engine_set_vapid(text, text), engine_claim_push(int), engine_drop_push(text) to service_role;

-- A test notification, so a person can check a device works.
alter table push_outbox drop constraint push_outbox_kind_check;
alter table push_outbox add constraint push_outbox_kind_check check (kind in ('approval', 'failure', 'test'));

create function send_test_push() returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if not exists (select 1 from public.push_subscriptions where user_id = uid) then
    raise exception 'Turn notifications on for this device first.' using errcode = '22023';
  end if;
  if (select count(*) from public.push_outbox where user_id = uid and kind = 'test' and created_at > now() - interval '1 minute') >= 3 then
    raise exception 'Wait a minute before sending another test.' using errcode = '22023';
  end if;
  insert into public.push_outbox (user_id, kind, title, body, url)
  values (uid, 'test', 'Notifications are on', 'This is a test. You will hear from Other when something needs you.', '/settings');
end $$;
revoke execute on function send_test_push() from public, anon;
grant execute on function send_test_push() to authenticated;
