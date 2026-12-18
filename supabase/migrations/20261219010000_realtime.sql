-- Live updates: the browser listens for changes to these tables. Row-level security still decides which
-- rows each person receives.
do $$
declare t text;
begin
  foreach t in array array['automation_runs', 'execution_steps', 'approvals', 'automation_events', 'content_drafts'] loop
    if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
