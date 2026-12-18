-- Release 2, part 4: connecting X and publishing to it.
-- Tokens live only in the vault (encrypted). The integrations row says who is connected and holds no secret.
-- Every function here is for the service role: the x-oauth and worker Edge Functions.

-- One row per sign-in attempt, used once, kept for minutes. No policies: nobody but the server can read it.
create table oauth_states (
  state text primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  code_verifier text not null,
  created_at timestamptz not null default now()
);
create index oauth_states_user_idx on oauth_states (user_id);
alter table oauth_states enable row level security;

create function engine_start_oauth(p_user uuid, p_state text, p_verifier text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.oauth_states where created_at < now() - interval '15 minutes';
  insert into public.oauth_states (state, user_id, code_verifier) values (p_state, p_user, p_verifier);
end $$;

-- Single use: reading a state deletes it. Expires after 10 minutes.
create function engine_take_oauth(p_state text) returns table (user_id uuid, code_verifier text)
language sql security definer set search_path = '' as $$
  delete from public.oauth_states where state = p_state and created_at > now() - interval '10 minutes'
  returning oauth_states.user_id, oauth_states.code_verifier
$$;

create function engine_store_x_tokens(p_user uuid, p_tokens jsonb, p_label text, p_scopes text[]) returns void
language plpgsql security definer set search_path = '' as $$
declare sid uuid; nm text := 'x_token:' || p_user;
begin
  select id into sid from vault.secrets where name = nm;
  if sid is null then perform vault.create_secret(p_tokens::text, nm, 'X access and refresh tokens');
  else perform vault.update_secret(sid, p_tokens::text); end if;
  insert into public.integrations (user_id, provider, status, account_label, scopes, credential_ref, last_error, connected_at)
  values (p_user, 'x', 'CONNECTED', p_label, p_scopes, nm, null, now())
  on conflict (user_id, provider) do update set status = 'CONNECTED', account_label = excluded.account_label,
    scopes = excluded.scopes, credential_ref = excluded.credential_ref, last_error = null, connected_at = now();
end $$;

create function engine_get_x_tokens(p_user uuid) returns jsonb
language sql security definer set search_path = '' as $$
  select decrypted_secret::jsonb from vault.decrypted_secrets where name = 'x_token:' || p_user
$$;

create function engine_x_error(p_user uuid, p_message text) returns void
language sql security definer set search_path = '' as $$
  update public.integrations set status = 'ERROR', last_error = p_message where user_id = p_user and provider = 'x'
$$;

create function engine_clear_x_tokens(p_user uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name = 'x_token:' || p_user;
  update public.integrations set status = 'DISCONNECTED', account_label = null, scopes = '{}', credential_ref = null,
    last_error = null where user_id = p_user and provider = 'x';
end $$;

-- A post that is really live: keep its id and link, record the X cost, finish the run.
create function engine_publish_succeeded(p_run uuid, p_draft uuid, p_post_id text, p_url text, p_attempt int, p_cost numeric)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.automation_runs;
begin
  select * into r from public.automation_runs where id = p_run;
  update public.content_drafts set status = 'PUBLISHED', published_post_id = p_post_id, published_url = p_url, published_at = now()
   where id = p_draft;
  insert into public.usage_records (user_id, run_id, provider, model, cost_usd) values (r.user_id, p_run, 'x', 'create-post', p_cost);
  perform public.engine_record_step(p_run, 'publish', 'Publish', 'x.publish', p_attempt, 'COMPLETED', null,
    jsonb_build_object('postId', p_post_id, 'url', p_url), null, 'Published to X');
  perform public.engine_finish_run(p_run, 'COMPLETED', 'Published after approval.');
end $$;

-- X did not say whether the post went out. Never retry on its own: a person must check the account.
create function engine_publish_unknown(p_run uuid, p_draft uuid, p_message text, p_attempt int)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update public.content_drafts set status = 'PUBLISH_UNKNOWN' where id = p_draft;
  perform public.engine_record_step(p_run, 'publish', 'Publish', 'x.publish', p_attempt, 'FAILED', null, null,
    jsonb_build_object('code', 'PUBLISH_UNKNOWN', 'message', p_message), 'Publish outcome unknown: ' || p_message);
  perform public.engine_finish_run(p_run, 'FAILED', 'The post may already be live. ' || p_message,
    jsonb_build_object('stepKey', 'publish', 'code', 'PUBLISH_UNKNOWN', 'message', p_message));
end $$;

revoke execute on function
  engine_start_oauth(uuid, text, text), engine_take_oauth(text),
  engine_store_x_tokens(uuid, jsonb, text, text[]), engine_get_x_tokens(uuid), engine_x_error(uuid, text),
  engine_clear_x_tokens(uuid), engine_publish_succeeded(uuid, uuid, text, text, int, numeric),
  engine_publish_unknown(uuid, uuid, text, int)
from public, anon, authenticated;
grant execute on function
  engine_start_oauth(uuid, text, text), engine_take_oauth(text),
  engine_store_x_tokens(uuid, jsonb, text, text[]), engine_get_x_tokens(uuid), engine_x_error(uuid, text),
  engine_clear_x_tokens(uuid), engine_publish_succeeded(uuid, uuid, text, text, int, numeric),
  engine_publish_unknown(uuid, uuid, text, int)
to service_role;
