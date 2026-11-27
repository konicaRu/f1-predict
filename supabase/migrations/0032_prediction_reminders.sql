-- 0032_prediction_reminders.sql — журнал баннеров-напоминаний «<ИМЯ>, твоего прогноза ещё нет!»
-- (2026-11-27). В день дедлайна deadline() (scripts/telegram/notify.js) шлёт в общий чат по баннеру
-- каждому, кто ещё не поставил прогноз. В день дедлайна два крон-слота (10:05 и 19:05 МСК) —
-- без журнала человек получил бы одно и то же напоминание дважды, а бесплатная квота Workers AI
-- ушла бы на повторы. Строку вставляем ДО генерации (заявка), при сбое отправки удаляем.
create table public.prediction_reminders (
  user_id    uuid   not null references public.users(id) on delete cascade,
  race_id    bigint not null references public.races(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, race_id)
);

-- Конвенция admin_notification_queue (0023): RLS без политик, гранты отозваны —
-- пишет только служебный скрипт под владельцем БД.
alter table public.prediction_reminders enable row level security;
revoke all on public.prediction_reminders from anon, authenticated;
