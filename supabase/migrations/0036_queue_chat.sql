-- 0036_queue_chat.sql — ночная очередь и для общего чата лиги (решение пользователя 2026-12-23:
-- с 21:00 до 10:00 МСК никаких сообщений ни в одном проекте).
-- Раньше в очереди жили только сообщения админу; теперь admin-notify ночью кладёт туда и замены
-- пилотов, и «Спасибо за прогноз». Применять ДО выкладки admin-notify: функция пишет эту колонку.
alter table public.admin_notification_queue
  add column if not exists chat text not null default 'admin' check (chat in ('admin', 'general'));
