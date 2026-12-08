-- ════════════════════════════════════════════════════════════════════════════
-- Sethly · Scheduler: automatic night report for restaurants
-- ════════════════════════════════════════════════════════════════════════════
-- Optional, like the receipt retry job (20261112001000_scheduler.sql): it needs
-- pg_cron, so "pnpm db:bundle" puts it in supabase/ekdum_scheduler.sql and the
-- test database skips it. Run it after 20261208000300_day_close.sql.
--
-- Every night at 23:45 IST (18:15 UTC; pg_cron runs in UTC) every active
-- restaurant outlet that made a bill today but was not closed gets a night
-- report anyway, marked "not counted yet" (public.queue_auto_night_reports).
-- The every-minute outbox job (ekdum-notification-outbox) then sends it.
-- Each outlet gets it at most once a day per channel; closing the day later
-- still sends the full report with the cash count.

create extension if not exists pg_cron;

-- cron.schedule with an existing name replaces that job, so this is safe to run again.
select cron.schedule('ekdum-night-report', '15 18 * * *', $$select public.queue_auto_night_reports()$$);
