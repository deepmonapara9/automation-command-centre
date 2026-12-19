-- 1. Sources a person has banned or likes, and editing what an automation researches.
-- 2. Approve now, post later.
-- 3. Results of published posts.
-- 4. Approve from Telegram.

-- ---------------------------------------------------------------------------------------------
-- 1. Sources
-- ---------------------------------------------------------------------------------------------

create table source_preferences (
  user_id uuid not null references profiles(id) on delete cascade,
  host text not null check (host ~ '^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?\.[a-z]{2,}$'),
  kind text not null check (kind in ('blocked', 'preferred')),
  created_at timestamptz not null default now(),
  primary key (user_id, host)
);
alter table source_preferences enable row level security;
create policy source_preferences_select on source_preferences for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on source_preferences from authenticated, anon;

-- "https://www.Example.com/path" -> "example.com"
create function private_clean_host(p text) returns text language sql immutable set search_path = '' as $$
  select lower(split_part(regexp_replace(btrim(coalesce(p, '')), '^(https?://)?(www\.)?', '', 'i'), '/', 1))
$$;

create function set_source_preference(p_host text, p_kind text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); h text := public.private_clean_host(p_host);
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if p_kind is not null and p_kind not in ('blocked', 'preferred') then raise exception 'Unknown kind.' using errcode = '22023'; end if;
  if h !~ '^[a-z0-9]([a-z0-9.-]{0,98}[a-z0-9])?\.[a-z]{2,}$' then raise exception 'That is not a website address.' using errcode = '22023'; end if;
  if p_kind is null then
    delete from public.source_preferences where user_id = uid and host = h;
  else
    if (select count(*) from public.source_preferences where user_id = uid) >= 100
       and not exists (select 1 from public.source_preferences where user_id = uid and host = h) then
      raise exception 'You can keep up to 100 sites on these lists.' using errcode = '22023';
    end if;
    insert into public.source_preferences (user_id, host, kind) values (uid, h, p_kind)
    on conflict (user_id, host) do update set kind = excluded.kind;
  end if;
end $$;

create function engine_source_preferences(p_user uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'blocked', coalesce((select jsonb_agg(host order by host) from public.source_preferences where user_id = p_user and kind = 'blocked'), '[]'::jsonb),
    'preferred', coalesce((select jsonb_agg(host order by host) from public.source_preferences where user_id = p_user and kind = 'preferred'), '[]'::jsonb))
$$;

-- Topics and feeds for the research step of an automation. Saved as a new version; runs already
-- started keep the version they began with.
create function update_automation_settings(p_automation uuid, p_topics text[], p_feeds text[]) returns automations
language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.automations; v public.automation_versions; plan jsonb; i int; found boolean := false;
        topics text[]; feeds text[]; nextv int;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select * into a from public.automations where id = p_automation and user_id = uid for update;
  if a.id is null then raise exception 'Automation not found.' using errcode = 'P0002'; end if;
  if a.status = 'ARCHIVED' then raise exception 'An archived automation cannot be changed.' using errcode = '22023'; end if;

  select coalesce(array_agg(distinct t), '{}') into topics
    from (select btrim(x) t from unnest(coalesce(p_topics, '{}')) x) s where length(t) between 2 and 40;
  if cardinality(topics) < 1 or cardinality(topics) > 8 then
    raise exception 'Give 1 to 8 topics, each 2 to 40 characters.' using errcode = '22023';
  end if;
  select coalesce(array_agg(distinct f), '{}') into feeds
    from (select btrim(x) f from unnest(coalesce(p_feeds, '{}')) x) s where f <> '';
  if cardinality(feeds) > 8 then raise exception 'Use up to 8 feeds.' using errcode = '22023'; end if;
  if exists (select 1 from unnest(feeds) f where f !~ '^https://[^[:space:]]{4,250}$') then
    raise exception 'Every feed must be a full https:// address.' using errcode = '22023';
  end if;

  select * into v from public.automation_versions where automation_id = a.id and version = a.active_version;
  plan := v.plan;
  for i in 0 .. jsonb_array_length(plan -> 'steps') - 1 loop
    if plan -> 'steps' -> i ->> 'type' = 'research.web' and coalesce(plan -> 'steps' -> i -> 'config' ->> 'mode', '') <> 'links' then
      plan := jsonb_set(plan, array['steps', i::text, 'config'],
                (coalesce(plan -> 'steps' -> i -> 'config', '{}'::jsonb) - 'feeds') || jsonb_build_object('topics', to_jsonb(topics))
                || case when cardinality(feeds) > 0 then jsonb_build_object('feeds', to_jsonb(feeds)) else '{}'::jsonb end, true);
      found := true;
    end if;
  end loop;
  if not found then raise exception 'This automation has nothing to research.' using errcode = '22023'; end if;

  select max(version) + 1 into nextv from public.automation_versions where automation_id = a.id;
  insert into public.automation_versions (automation_id, version, plan, approved_at) values (a.id, nextv, plan, now());
  update public.automations set active_version = nextv, updated_at = now() where id = a.id returning * into a;
  perform public.append_event(uid, a.id, null, 'automation.updated',
    jsonb_build_object('message', 'Changed what “' || a.name || '” researches (version ' || nextv || ')'), now());
  return a;
end $$;

revoke execute on function private_clean_host(text), set_source_preference(text, text), engine_source_preferences(uuid),
  update_automation_settings(uuid, text[], text[]) from public, anon;
grant execute on function set_source_preference(text, text), update_automation_settings(uuid, text[], text[]) to authenticated;
revoke execute on function engine_source_preferences(uuid) from authenticated;
grant execute on function engine_source_preferences(uuid) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 2. Approve now, post later
-- ---------------------------------------------------------------------------------------------

alter table approvals add column publish_after timestamptz;

drop function decide_approval(uuid, text, text, int, text);
create function decide_approval(
  p_id uuid, p_decision text, p_text text default null, p_revision int default null, p_note text default null,
  p_publish_at timestamptz default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); a public.approvals; d public.content_drafts; run public.automation_runs; problem text;
        later boolean := false; tz text;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if p_decision not in ('approve', 'reject') then raise exception 'Unknown decision.' using errcode = '22023'; end if;
  if p_publish_at is not null and (p_publish_at < now() - interval '1 minute' or p_publish_at > now() + interval '7 days') then
    raise exception 'Pick a time from now to 7 days ahead.' using errcode = '22023';
  end if;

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
    later := p_publish_at is not null and p_publish_at > now() + interval '1 minute';
    update public.content_drafts
       set content = p_text, status = 'APPROVED',
           revision = case when p_text <> content then revision + 1 else revision end
     where id = d.id returning * into d;
    update public.approvals
       set status = 'APPROVED', reviewed_at = now(), publish_after = case when later then p_publish_at end,
           approved_action = jsonb_build_object('text', p_text, 'revision', d.revision)
     where id = a.id returning * into a;
    update public.execution_steps set status = 'COMPLETED', completed_at = now()
     where run_id = a.run_id and step_key = a.step_key and status = 'RUNNING';
    select timezone into tz from public.profiles where id = uid;
    update public.automation_runs
       set status = 'RUNNING',
           summary = case when later then 'Approved. Scheduled to post at ' || to_char(p_publish_at at time zone coalesce(tz, 'UTC'), 'DD Mon HH24:MI') || '.'
                          else 'Approved. Ready to publish.' end
     where id = a.run_id;
    perform public.append_event(uid, run.automation_id, a.run_id, 'approval.approved',
      jsonb_build_object('message', case when later then 'Approved an X post, to be posted later' else 'Approved an X post' end,
                         'approvalId', a.id), now());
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
revoke execute on function decide_approval(uuid, text, text, int, text, timestamptz) from public, anon;
grant execute on function decide_approval(uuid, text, text, int, text, timestamptz) to authenticated;

-- Holds an approved run until its post time. It is not picked up again before then.
create function engine_defer_run(p_run uuid, p_until timestamptz) returns void
language sql security definer set search_path = '' as $$
  update public.automation_runs set lease_until = p_until where id = p_run and status = 'RUNNING'
$$;
revoke execute on function engine_defer_run(uuid, timestamptz) from public, anon, authenticated;
grant execute on function engine_defer_run(uuid, timestamptz) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 3. Results of published posts
-- ---------------------------------------------------------------------------------------------

create table post_metrics (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  draft_id uuid not null references content_drafts(id) on delete cascade,
  slot text not null check (slot in ('1h', '24h', '7d')),
  taken_at timestamptz not null default now(),
  likes int, reposts int, replies int, quotes int, impressions int,
  error text check (length(error) <= 200),
  unique (draft_id, slot)
);
alter table post_metrics enable row level security;
create policy post_metrics_select on post_metrics for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on post_metrics from authenticated, anon;

create function engine_posts_needing_metrics(p_limit int default 5)
returns table (draft_id uuid, user_id uuid, post_id text, slot text)
language sql stable security definer set search_path = '' as $$
  select d.id, d.user_id, d.published_post_id, s.slot
    from public.content_drafts d
    cross join (values ('1h', interval '1 hour'), ('24h', interval '24 hours'), ('7d', interval '7 days')) s(slot, age)
   where d.status = 'PUBLISHED' and d.published_post_id is not null
     and d.published_at <= now() - s.age and d.published_at > now() - interval '8 days'
     and not exists (select 1 from public.post_metrics m where m.draft_id = d.id and m.slot = s.slot)
   order by d.published_at, s.age
   limit p_limit
$$;

create function engine_record_metrics(
  p_draft uuid, p_slot text, p_likes int, p_reposts int, p_replies int, p_quotes int, p_impressions int, p_error text, p_cost numeric
) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select user_id into uid from public.content_drafts where id = p_draft;
  if uid is null then return; end if;
  insert into public.post_metrics (user_id, draft_id, slot, likes, reposts, replies, quotes, impressions, error)
  values (uid, p_draft, p_slot, p_likes, p_reposts, p_replies, p_quotes, p_impressions, left(p_error, 200))
  on conflict (draft_id, slot) do nothing;
  if p_error is null and p_cost > 0 then
    insert into public.usage_records (user_id, provider, model, cost_usd) values (uid, 'x', 'read-post', p_cost);
  end if;
end $$;
revoke execute on function engine_posts_needing_metrics(int), engine_record_metrics(uuid, text, int, int, int, int, int, text, numeric) from public, anon, authenticated;
grant execute on function engine_posts_needing_metrics(int), engine_record_metrics(uuid, text, int, int, int, int, int, text, numeric) to service_role;

-- ---------------------------------------------------------------------------------------------
-- 4. Telegram
-- ---------------------------------------------------------------------------------------------

create table telegram_links (
  user_id uuid primary key references profiles(id) on delete cascade,
  chat_id bigint not null unique,
  linked_at timestamptz not null default now()
);
alter table telegram_links enable row level security;
create policy telegram_links_select on telegram_links for select to authenticated using (user_id = (select auth.uid()));
revoke insert, update, delete on telegram_links from authenticated, anon;

create table telegram_link_codes (
  code text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  expires_at timestamptz not null
);
alter table telegram_link_codes enable row level security;
revoke all on telegram_link_codes from authenticated, anon;

create table chat_outbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete cascade,
  approval_id uuid not null references approvals(id) on delete cascade,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index chat_outbox_pending_idx on chat_outbox (created_at) where sent_at is null;
alter table chat_outbox enable row level security;
revoke all on chat_outbox from authenticated, anon;

create function create_telegram_link_code() returns text language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); c text := encode(extensions.gen_random_bytes(6), 'hex');
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  delete from public.telegram_link_codes where user_id = uid or expires_at < now();
  insert into public.telegram_link_codes (code, user_id, expires_at) values (c, uid, now() + interval '15 minutes');
  return c;
end $$;

create function unlink_telegram() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  delete from public.telegram_links where user_id = auth.uid();
  delete from public.telegram_link_codes where user_id = auth.uid();
end $$;
revoke execute on function create_telegram_link_code(), unlink_telegram() from public, anon;
grant execute on function create_telegram_link_code(), unlink_telegram() to authenticated;

create function private_chat_on_approval() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'PENDING' and exists (select 1 from public.telegram_links where user_id = new.user_id) then
    insert into public.chat_outbox (user_id, approval_id) values (new.user_id, new.id);
  end if;
  return new;
end $$;
create trigger chat_on_approval after insert on approvals for each row execute function private_chat_on_approval();
revoke execute on function private_chat_on_approval() from public, anon, authenticated;

create function engine_get_telegram_secret() returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'telegram_webhook_secret'
$$;
create function engine_set_telegram_secret(p text) returns void language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from vault.decrypted_secrets where name = 'telegram_webhook_secret') then
    perform vault.create_secret(p, 'telegram_webhook_secret', 'Proves a request came from Telegram');
  end if;
end $$;

create function engine_link_telegram(p_code text, p_chat bigint) returns boolean language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select user_id into uid from public.telegram_link_codes where code = p_code and expires_at > now();
  if uid is null then return false; end if;
  delete from public.telegram_links where chat_id = p_chat or user_id = uid;
  insert into public.telegram_links (user_id, chat_id) values (uid, p_chat);
  delete from public.telegram_link_codes where user_id = uid;
  return true;
end $$;

-- Pending approval messages to send, each with where to send it. Marked sent as it is taken.
create function engine_claim_chat(p_limit int default 10) returns jsonb language plpgsql security definer set search_path = '' as $$
declare out jsonb;
begin
  delete from public.chat_outbox where sent_at < now() - interval '7 days';
  with picked as (
    select id from public.chat_outbox where sent_at is null order by created_at limit p_limit for update skip locked
  ), upd as (
    update public.chat_outbox o set sent_at = now() from picked p where o.id = p.id returning o.*
  )
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', u.id, 'chatId', l.chat_id, 'approvalId', a.id, 'revision', d.revision, 'text', d.content,
      'automation', au.name, 'expiresAt', a.expires_at)), '[]'::jsonb)
    into out
    from upd u
    join public.approvals a on a.id = u.approval_id and a.status = 'PENDING'
    join public.content_drafts d on d.id = a.draft_id
    join public.automation_runs r on r.id = a.run_id
    join public.automations au on au.id = r.automation_id
    join public.telegram_links l on l.user_id = u.user_id;
  return out;
end $$;

-- What a chat message needs to show about an approval, for the person linked to that chat.
create function engine_chat_approval(p_chat bigint, p_approval uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('status', a.status, 'revision', d.revision, 'text', d.content, 'expired', a.expires_at <= now())
    from public.approvals a
    join public.telegram_links l on l.user_id = a.user_id and l.chat_id = p_chat
    join public.content_drafts d on d.id = a.draft_id
   where a.id = p_approval
$$;

-- Decides an approval as the person linked to a chat, exactly as the app would for them.
create function engine_chat_decide(p_chat bigint, p_approval uuid, p_decision text, p_revision int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare uid uuid; d public.content_drafts; res jsonb;
begin
  select l.user_id into uid from public.telegram_links l where l.chat_id = p_chat;
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_linked', 'message', 'This chat is not linked to an account.'); end if;
  select cd.* into d from public.approvals a join public.content_drafts cd on cd.id = a.draft_id
   where a.id = p_approval and a.user_id = uid;
  if d.id is null then return jsonb_build_object('ok', false, 'error', 'not_found', 'message', 'Approval not found.'); end if;
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  res := public.decide_approval(p_approval, p_decision, case when p_decision = 'approve' then d.content end,
                                p_revision, case when p_decision = 'reject' then 'Rejected from Telegram' end);
  perform set_config('request.jwt.claims', '', true);
  return res;
end $$;

revoke execute on function engine_get_telegram_secret(), engine_set_telegram_secret(text), engine_link_telegram(text, bigint),
  engine_claim_chat(int), engine_chat_approval(bigint, uuid), engine_chat_decide(bigint, uuid, text, int) from public, anon, authenticated;
grant execute on function engine_get_telegram_secret(), engine_set_telegram_secret(text), engine_link_telegram(text, bigint),
  engine_claim_chat(int), engine_chat_approval(bigint, uuid), engine_chat_decide(bigint, uuid, text, int) to service_role;
