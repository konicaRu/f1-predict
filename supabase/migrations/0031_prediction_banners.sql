-- 0031_prediction_banners.sql — баннер «Спасибо за прогноз» вместо шутки Gemini (2026-11-27).
--
-- Картинку рисует Cloudflare Workers AI внутри Edge Function admin-notify, админ получает её
-- фото-сообщением с подписью «X поставил прогноз на Y» и при желании пересылает в общий чат.
--
-- prediction_banners — журнал «баннер на эту пару участник+гонка уже заказан». Нужен как
-- защита бесплатной дневной квоты Workers AI: эндпоинт admin-notify открыт под публичным
-- anon-ключом, и без журнала повторные вызовы с реальной парой user/race жгли бы квоту
-- раз за разом. Строку вставляем ДО генерации (заявка), при сбое генерации удаляем.
create table public.prediction_banners (
  user_id    uuid   not null references public.users(id) on delete cascade,
  race_id    bigint not null references public.races(id) on delete cascade,
  prompt     text   not null,
  created_at timestamptz not null default now(),
  primary key (user_id, race_id)
);

-- Конвенция admin_notification_queue (0023): RLS без политик, гранты отозваны —
-- таблица только для service-role.
alter table public.prediction_banners enable row level security;
revoke all on public.prediction_banners from anon, authenticated;

-- Ночью (тихие часы) уведомление ложится в очередь и уходит утром из adminflush
-- (scripts/telegram/notify.js). С баннером в очереди должна жить и сама картинка:
-- JPEG в base64 (~330 КБ на строку, строк — единицы за ночь). NULL — обычное текстовое сообщение.
alter table public.admin_notification_queue add column photo_b64 text;
