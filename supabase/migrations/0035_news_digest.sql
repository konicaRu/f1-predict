-- 0035_news_digest.sql — таблицы под-проекта news-digest/ (дайджест новостей Ф1, план — news-digest/PLAN.md).
--
-- С лигой прогнозов не связаны: читает и пишет их только скрипт news-digest через SUPABASE_DB_URL.
-- Конвенция служебных таблиц (job_runs, admin_notification_queue): RLS без политик + отзыв грантов.
--
-- Почему отдельная news_runs, а не только job_runs: сторож (watchdog/checks.ts, п.3) шлёт тревогу
-- на КАЖДУЮ строку errors[] в job_runs. Сбой одного источника из ~30 — штатная ситуация, его место
-- в отчёте о прогоне (news_runs.report), а в job_runs пишется только падение прогона целиком.
-- news_runs же даёт историю по источникам: «сломан N прогонов подряд» в отчёте.

-- История = одна новость, склеенная из записей разных источников.
create table public.news_stories (
  id            bigint generated always as identity primary key,
  title_ru      text        not null,
  summary_ru    text,
  importance    smallint    not null check (importance between 1 and 5),
  -- confirmed 🟢 / trusted 🟡 / rumour 🟠 / denied 🔴 — считает код (news-digest/pipeline/label.js)
  label         text        not null check (label in ('confirmed','trusted','rumour','denied')),
  first_seen_at timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  sent_at       timestamptz,          -- когда отправлена срочным сообщением (null — не отправлялась)
  sent_label    text check (sent_label in ('confirmed','trusted','rumour','denied')), -- метка на момент отправки
  digest_at     timestamptz           -- когда вошла в дайджест недели
);
create index news_stories_first_seen_idx on public.news_stories (first_seen_at desc);

-- Сырая запись из источника (статья, пост, сообщение канала).
create table public.news_items (
  id           bigint generated always as identity primary key,
  source_id    text        not null,  -- id из news-digest/sources.json
  url          text        not null unique,
  title        text        not null,
  text         text,
  image_url    text,
  lang         text,
  tier         text        not null check (tier in ('official','trusted','rumour','signal')),
  published_at timestamptz,
  fetched_at   timestamptz not null default now(),
  title_hash   text,                  -- хэш нормализованного заголовка (дедуп перепечаток)
  is_news      boolean,               -- null — ещё не разобрана нейросетью
  story_id     bigint references public.news_stories(id) on delete set null,
  refers_to    text,                  -- «ссылается на» другое издание (не считается независимым)
  is_denial    boolean     not null default false
);
create index news_items_story_idx on public.news_items (story_id);
create index news_items_pending_idx on public.news_items (fetched_at) where is_news is null;
create index news_items_title_hash_idx on public.news_items (title_hash);

-- Прогон агента: отчёт для владельца (что опрошено, результат, что извлечено, ошибки).
create table public.news_runs (
  id          bigint generated always as identity primary key,
  mode        text        not null check (mode in ('collect','digest')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean     not null,
  report      jsonb       not null default '{}'::jsonb
);
create index news_runs_mode_started_idx on public.news_runs (mode, started_at desc);

alter table public.news_stories enable row level security;
alter table public.news_items   enable row level security;
alter table public.news_runs    enable row level security;
revoke all on public.news_stories from anon, authenticated;
revoke all on public.news_items   from anon, authenticated;
revoke all on public.news_runs    from anon, authenticated;
-- Default privileges Supabase выдают anon/authenticated и на identity-последовательности (тот же класс, что 0017-0020).
revoke all on sequence public.news_stories_id_seq from anon, authenticated;
revoke all on sequence public.news_items_id_seq   from anon, authenticated;
revoke all on sequence public.news_runs_id_seq    from anon, authenticated;
