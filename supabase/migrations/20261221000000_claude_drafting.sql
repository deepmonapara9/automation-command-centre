-- Drafting with Claude: which model, the person's writing style, and their own API key in the vault.

alter table profiles
  add column ai_model text not null default 'claude-haiku-5-5' check (ai_model in ('claude-haiku-5-5', 'claude-sonnet-5-5')),
  add column writing_style text check (writing_style is null or length(writing_style) <= 1500);
grant update (ai_model, writing_style) on profiles to authenticated;

-- The key is kept in the vault under the person's id. The browser can store it and see only its last four
-- characters; it can never read it back.
create function save_anthropic_key(p_key text) returns void language plpgsql security definer set search_path = '' as $$
declare uid uuid := auth.uid(); k text := btrim(coalesce(p_key, ''));
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  if k !~ '^sk-ant-[A-Za-z0-9_-]{20,250}$' then
    raise exception 'That does not look like an Anthropic API key. It starts with sk-ant-.' using errcode = '22023';
  end if;
  delete from vault.secrets where name = 'anthropic_key:' || uid;
  perform vault.create_secret(k, 'anthropic_key:' || uid, 'Anthropic API key for drafting');
end $$;

create function remove_anthropic_key() returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  delete from vault.secrets where name = 'anthropic_key:' || auth.uid();
end $$;

create function ai_key_status() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := auth.uid(); k text;
begin
  if uid is null then raise exception 'Not signed in.' using errcode = '28000'; end if;
  select decrypted_secret into k from vault.decrypted_secrets where name = 'anthropic_key:' || uid;
  return jsonb_build_object('connected', k is not null, 'last4', case when k is null then null else right(k, 4) end);
end $$;

create function engine_get_anthropic_key(p_user uuid) returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'anthropic_key:' || p_user
$$;

revoke execute on function save_anthropic_key(text), remove_anthropic_key(), ai_key_status(), engine_get_anthropic_key(uuid) from public, anon;
grant execute on function save_anthropic_key(text), remove_anthropic_key(), ai_key_status() to authenticated;
revoke execute on function engine_get_anthropic_key(uuid) from authenticated;
grant execute on function engine_get_anthropic_key(uuid) to service_role;
