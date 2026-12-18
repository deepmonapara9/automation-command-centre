-- Release 2 schema, from the PRD's Prisma schema. Sign-in uses Supabase Auth (email magic link);
-- profiles.id is the auth user id. Every table is owned by a user and protected by row level security.

create type automation_status as enum ('DRAFT','ACTIVE','PAUSED','ARCHIVED');
create type trigger_type as enum ('MANUAL','SCHEDULE');
create type run_status as enum ('QUEUED','RUNNING','WAITING_APPROVAL','COMPLETED','FAILED','CANCELLED');
create type step_status as enum ('PENDING','RUNNING','COMPLETED','FAILED','SKIPPED');
create type approval_status as enum ('PENDING','APPROVED','REJECTED','EXPIRED');
create type integration_status as enum ('CONNECTED','DISCONNECTED','ERROR');
create type draft_status as enum ('DRAFT','PENDING_APPROVAL','APPROVED','REJECTED','PUBLISHING','PUBLISHED','PUBLISH_FAILED','PUBLISH_UNKNOWN');

create table profiles (
  id uuid primary key references auth.users(id) on delete restrict,
  email text not null unique,
  name text,
  timezone text not null default 'UTC',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table automations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  name text not null,
  description text,
  instruction text,
  status automation_status not null default 'DRAFT',
  trigger_type trigger_type not null,
  schedule_config jsonb,
  next_run_at timestamptz,
  active_version int,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index automations_user_status_idx on automations (user_id, status);

create table automation_versions (
  id uuid primary key default gen_random_uuid(),
  automation_id uuid not null references automations(id) on delete restrict,
  version int not null,
  plan jsonb not null,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  unique (automation_id, version)
);

create table integrations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  provider text not null,
  status integration_status not null default 'DISCONNECTED',
  account_label text,
  scopes text[] not null default '{}',
  -- Points to an encrypted secret. Tokens never go in this table.
  credential_ref text,
  last_error text,
  connected_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, provider)
);

create table automation_runs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  automation_id uuid not null references automations(id) on delete restrict,
  version_id uuid not null references automation_versions(id) on delete restrict,
  triggered_by trigger_type not null,
  idempotency_key text not null unique,
  external_execution_id text unique,
  status run_status not null default 'QUEUED',
  started_at timestamptz,
  completed_at timestamptz,
  duration_ms int,
  error jsonb,
  created_at timestamptz not null default now()
);
create index runs_automation_idx on automation_runs (automation_id, created_at);
create index runs_user_status_idx on automation_runs (user_id, status, created_at);
create index runs_version_idx on automation_runs (version_id);

create table execution_steps (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references automation_runs(id) on delete restrict,
  step_key text not null,
  attempt int not null default 1,
  name text not null,
  status step_status not null default 'PENDING',
  input jsonb,
  output jsonb,
  error jsonb,
  started_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (run_id, step_key, attempt)
);

create table automation_events (
  id uuid primary key default gen_random_uuid(),
  -- Global order, the live-update cursor.
  position bigint generated always as identity unique,
  user_id uuid not null references profiles(id) on delete restrict,
  automation_id uuid not null references automations(id) on delete restrict,
  run_id uuid references automation_runs(id) on delete restrict,
  sequence int,
  type text not null,
  payload jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (run_id, sequence),
  constraint payload_size check (pg_column_size(payload) <= 65536)
);
create index events_user_position_idx on automation_events (user_id, position);
create index events_automation_idx on automation_events (automation_id);

create table content_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  automation_id uuid not null references automations(id) on delete restrict,
  run_id uuid references automation_runs(id) on delete restrict,
  platform text not null,
  content text not null,
  revision int not null default 1,
  status draft_status not null default 'DRAFT',
  -- Set with status PUBLISHING before calling X. Only one worker can make that change.
  publish_key text unique,
  published_post_id text,
  published_url text,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (platform, published_post_id)
);
create index drafts_automation_status_idx on content_drafts (automation_id, status);
create index drafts_user_idx on content_drafts (user_id);
create index drafts_run_idx on content_drafts (run_id);

create table approvals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  run_id uuid not null references automation_runs(id) on delete restrict,
  draft_id uuid references content_drafts(id) on delete restrict,
  step_key text not null,
  status approval_status not null default 'PENDING',
  proposed_action jsonb not null,
  approved_action jsonb,
  note text,
  expires_at timestamptz not null,
  reviewed_at timestamptz,
  delivered_at timestamptz,
  created_at timestamptz not null default now()
);
create index approvals_user_status_idx on approvals (user_id, status, created_at);
create index approvals_run_idx on approvals (run_id);
create index approvals_draft_idx on approvals (draft_id);

create table usage_records (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  run_id uuid references automation_runs(id) on delete restrict,
  provider text not null,
  model text,
  input_tokens int,
  output_tokens int,
  cost_usd numeric(12,6),
  created_at timestamptz not null default now()
);
create index usage_user_created_idx on usage_records (user_id, created_at);
create index usage_run_idx on usage_records (run_id);

create table memory_items (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references profiles(id) on delete restrict,
  automation_id uuid references automations(id) on delete restrict,
  kind text not null,
  content text not null,
  source text not null,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index memory_user_kind_idx on memory_items (user_id, kind);
create index memory_automation_idx on memory_items (automation_id);

-- Keep updated_at honest.
create function set_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;
create trigger profiles_updated before update on profiles for each row execute function set_updated_at();
create trigger automations_updated before update on automations for each row execute function set_updated_at();
create trigger integrations_updated before update on integrations for each row execute function set_updated_at();
create trigger drafts_updated before update on content_drafts for each row execute function set_updated_at();
create trigger memory_updated before update on memory_items for each row execute function set_updated_at();

-- A profile is created for every new sign-in.
create function handle_new_user() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email) values (new.id, new.email);
  return new;
end $$;
revoke execute on function handle_new_user() from public, anon, authenticated;
create trigger on_auth_user_created after insert on auth.users for each row execute function handle_new_user();

-- Events are never edited. Sequence is assigned while holding a lock on the run, so it has no gaps or repeats.
create function append_event(
  p_user uuid, p_automation uuid, p_run uuid, p_type text, p_payload jsonb, p_occurred timestamptz
) returns automation_events language plpgsql set search_path = '' as $$
declare seq int; ev public.automation_events;
begin
  if p_run is not null then
    perform 1 from public.automation_runs where id = p_run and user_id = p_user for update;
    select coalesce(max(sequence), 0) + 1 into seq from public.automation_events where run_id = p_run;
  end if;
  insert into public.automation_events (user_id, automation_id, run_id, sequence, type, payload, occurred_at)
  values (p_user, p_automation, p_run, seq, p_type, coalesce(p_payload, '{}'::jsonb), p_occurred)
  returning * into ev;
  return ev;
end $$;
revoke execute on function append_event(uuid, uuid, uuid, text, jsonb, timestamptz) from public, anon, authenticated;

create function prevent_event_changes() returns trigger language plpgsql set search_path = '' as $$
begin raise exception 'events are never edited or deleted'; end $$;
create trigger events_immutable before update or delete on automation_events for each row execute function prevent_event_changes();

-- Decide an approval with a conditional update on PENDING and an unexpired expires_at.
-- No row returned means it was already settled or has expired.
create function decide_approval(p_id uuid, p_status approval_status, p_action jsonb, p_note text)
returns approvals language plpgsql set search_path = '' as $$
declare a public.approvals;
begin
  if p_status not in ('APPROVED','REJECTED') then raise exception 'invalid decision'; end if;
  update public.approvals
     set status = p_status, approved_action = p_action, note = p_note, reviewed_at = now()
   where id = p_id and status = 'PENDING' and expires_at > now()
  returning * into a;
  return a;
end $$;
revoke execute on function decide_approval(uuid, approval_status, jsonb, text) from public, anon;

-- Row level security: every record is checked against its owner.
alter table profiles enable row level security;
alter table automations enable row level security;
alter table automation_versions enable row level security;
alter table integrations enable row level security;
alter table automation_runs enable row level security;
alter table execution_steps enable row level security;
alter table automation_events enable row level security;
alter table content_drafts enable row level security;
alter table approvals enable row level security;
alter table usage_records enable row level security;
alter table memory_items enable row level security;

create policy profiles_select on profiles for select to authenticated using (id = (select auth.uid()));
create policy profiles_update on profiles for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy automations_select on automations for select to authenticated using (user_id = (select auth.uid()));
create policy automations_insert on automations for insert to authenticated with check (user_id = (select auth.uid()));
create policy automations_update on automations for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy versions_select on automation_versions for select to authenticated
  using (exists (select 1 from automations a where a.id = automation_id and a.user_id = (select auth.uid())));
create policy versions_insert on automation_versions for insert to authenticated
  with check (exists (select 1 from automations a where a.id = automation_id and a.user_id = (select auth.uid())));

create policy integrations_select on integrations for select to authenticated using (user_id = (select auth.uid()));

create policy runs_select on automation_runs for select to authenticated using (user_id = (select auth.uid()));
create policy steps_select on execution_steps for select to authenticated
  using (exists (select 1 from automation_runs r where r.id = run_id and r.user_id = (select auth.uid())));
create policy events_select on automation_events for select to authenticated using (user_id = (select auth.uid()));

create policy drafts_select on content_drafts for select to authenticated using (user_id = (select auth.uid()));
create policy drafts_update on content_drafts for update to authenticated
  using (user_id = (select auth.uid()) and status = 'PENDING_APPROVAL')
  with check (user_id = (select auth.uid()) and status = 'PENDING_APPROVAL');

create policy approvals_select on approvals for select to authenticated using (user_id = (select auth.uid()));
create policy approvals_update on approvals for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy usage_select on usage_records for select to authenticated using (user_id = (select auth.uid()));

create policy memory_select on memory_items for select to authenticated using (user_id = (select auth.uid()));
create policy memory_insert on memory_items for insert to authenticated with check (user_id = (select auth.uid()));
create policy memory_update on memory_items for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy memory_delete on memory_items for delete to authenticated using (user_id = (select auth.uid()));
