-- The bot token can live in the vault, like the worker and webhook secrets, so it can be set without the dashboard.
-- The token itself is never written in a migration or a file.

create function engine_get_telegram_token() returns text language sql security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'telegram_bot_token'
$$;

create function engine_set_telegram_token(p text) returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from vault.secrets where name = 'telegram_bot_token';
  perform vault.create_secret(p, 'telegram_bot_token', 'Telegram bot token for approving drafts');
end $$;

revoke execute on function engine_get_telegram_token(), engine_set_telegram_token(text) from public, anon, authenticated;
grant execute on function engine_get_telegram_token(), engine_set_telegram_token(text) to service_role;

-- Sends waiting approval messages to Telegram every minute.
select cron.schedule('telegram-tick', '* * * * *', $job$
  select net.http_post(
    url := 'https://vmwrtnpmknpxgxetbeyv.supabase.co/functions/v1/telegram',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-worker-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'worker_secret')),
    body := '{"action":"drain"}'::jsonb,
    timeout_milliseconds := 60000);
$job$);
