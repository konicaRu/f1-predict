# ARCHITECTURE — F1 News Digest

> Целевое устройство. Статус каждой части — в `PLAN.md`. Сделано (2026-12-09): каркас — таблицы,
> `run.js`, отчёт о прогоне, workflow; сборщик RSS и дедуп. Нейросети пока нет.
> Общая архитектура проекта — `../ARCHITECTURE.md`.

## Назначение

Обход источников новостей Ф1 → склейка одной истории из разных источников → метка
достоверности → короткое саммари на русском со ссылками → Telegram.

## Место в проекте

Отдельная папка в том же репозитории. С лигой прогнозов делит только инфраструктуру:

| Общее | Как используется |
|---|---|
| Supabase (Postgres) | свои таблицы `news_*` (миграция `0035`); таблица `drivers` — только чтение; `job_runs` — только пульс и падение прогона |
| Telegram-бот | тот же `TELEGRAM_BOT_TOKEN`; адресат — `TELEGRAM_ADMIN_CHAT_ID`, позже `TELEGRAM_CHAT_ID` |
| Gemini | тот же `GEMINI_API_KEY`, что у GridBot (квота общая) |
| GitHub Actions | свой workflow `news-digest.yml` |

Код лиги новости не трогает, новости не трогают код лиги.

## Поток данных

```mermaid
flowchart LR
  subgraph C[Сборщики]
    RSS[rss<br/>журналы, сайты команд]
    TG[telegram<br/>t.me/s/канал]
    BS[bluesky]
    IG[instagram<br/>Business Discovery]
    RD[reddit<br/>signal]
  end
  C --> N[Нормализация<br/>общий формат]
  N --> D[Дедуп<br/>URL + хэш]
  D --> V{картинка без<br/>текста?}
  V -- да --> VIS[Gemini vision]
  V -- нет --> T
  VIS --> T[LLM-отбор пачкой<br/>новость? история? важность]
  T --> L[Метка достоверности<br/>чистый код]
  L --> S[Саммари RU<br/>LLM]
  S --> P[Telegram]
  C -. счётчики и ошибки .-> R[Отчёт о прогоне<br/>в личку]
  T -.-> R
  P -.-> R
  DB[(Supabase<br/>news_items<br/>news_stories)] <--> D
  DB <--> T
  DB <--> P
```

## Компоненты

| Путь | Что делает |
|---|---|
| `config.json` ✅ | `report_mode`, `urgent_per_day` и источники: `id, name, type, url, lang, tier, group[, via]` |
| `lib.js` ✅ | БД с ретраем обрывов, пульс `job_runs`, отправка в Telegram (`silent` — ночью) |
| `collectors/<type>.js` | забирает свежие записи источника, возвращает массив в общем формате; сбой одного источника не роняет прогон |
| `collectors/rss.js` ✅ | RSS 2.0 / Atom без зависимостей; чистит HTML/CDATA/сущности; Google News — снимает « - Издание»; YouTube — описание из `media:description`; один повтор на сбой |
| `collectors/telegram.js` ✅ | публичный канал через веб-превью `t.me/s/<channel>` (без ключей); пост → заголовок из первой строки; посты без текста пропускаются |
| `pipeline/dedup.js` ✅ | отсекает старое (`max_age_days`) и виденное (URL без трекинга, хэш заголовка за 7 дней), пишет `news_items` |
| `pipeline/llm.js` ✅ | цепочка моделей «провайдер:модель» из `config.llm` — три модели Gemini; провайдер `github:` есть, но в цепочках не используется (GitHub Models отвечает «OK»); JSON; счётчики и причины фолбэка для отчёта |
| `pipeline/triage.js` ✅ | пачкой по 40: новость/нет, к какой истории (существующей за 7 дней или новой), важность 1–5, опровержение, «ссылается на»; затем пересчёт меток затронутых историй |
| `pipeline/label.js` ✅ | метка по правилам `PLAN.md` — чистая функция; независимость по `publisher` |
| `pipeline/summary.js` ✅ | заголовок и саммари истории на русском — только для отправляемых |
| `publish/news.js` ✅ | срочное, смена метки, дайджест; Telegram HTML, источники — кликабельные названия |
| `publish/report.js` ✅ | служебный отчёт о прогоне в личку: опрошенные источники и их результат, сколько извлечено на каждом этапе, вызовы LLM, ошибки |
| `run.js` ✅ | точка входа: `node run.js collect\|digest [--dry-run]`; реестр `COLLECTORS` по типу источника (пока пуст) |

## Общий формат записи

```js
{ source_id, url, title, text, image_url, published_at, lang, tier }
// tier: 'official' | 'trusted' | 'rumour' | 'signal'
```

## Схема БД (черновик)

```sql
news_items   -- сырые записи из источников (схема — supabase/migrations/0035_news_digest.sql)
  id, source_id, url unique, title, text, image_url, lang, tier,
  published_at, fetched_at, is_news bool null, story_id → news_stories,
  refers_to text null, is_denial bool

news_stories -- история = кластер записей
  id, title_ru, summary_ru, importance 1..5, label confirmed|trusted|rumour|denied,
  first_seen_at, updated_at, sent_at null, sent_label null, digest_at null

news_items   -- + title_hash (дедуп перепечаток)

news_runs    -- отчёт о прогоне (D12)
  id, mode collect|digest, started_at, finished_at, ok, report jsonb
```

Почему `news_runs`, а не `job_runs.errors`: сторож шлёт тревогу на каждую строку `errors[]`;
сбой одного источника — штатная ситуация для отчёта, не для тревоги.

RLS включён, политик для `anon`/`authenticated` нет: доступ только у скрипта через
`SUPABASE_DB_URL` (как у остальных `scripts/*`).

## Расписание и запуск

`.github/workflows/news-digest.yml` (Node 20):
- `17 6,12,18 * * *` — `collect` (09:17, 15:17, 21:17 МСК): сбор → отбор → метки → срочное (важность 5, ≤2/день) + смена меток.
- `17 7 * * 5` — `digest`: дайджест недели, пятница 10:17 МСК.
- `workflow_dispatch` — ручной запуск любого режима.

Каждый прогон → строка в `job_runs` (`news:collect`, `news:digest`) и отчёт о прогоне в личку
(режим `every` / `daily` / `errors`, см. `PLAN.md`).

## Секреты

| Секрет | Есть? | Для чего |
|---|---|---|
| `SUPABASE_DB_URL` | ✅ | БД |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ADMIN_CHAT_ID` | ✅ | отправка в личку |
| `GEMINI_API_KEY` | ✅ | LLM и vision |
| `GITHUB_TOKEN` | ✅ (встроенный) | GitHub Models — сейчас не используется (см. `PLAN.md` D2) |
| `META_IG_TOKEN`, `META_IG_USER_ID` | ❌ фаза 3 | Instagram Business Discovery |

## Порядок прогона collect

1. Сеть: прямые RSS — по 6 параллельно; Google News — по одному с паузой 2,5 с (429 на частые запросы).
2. БД: запись источников **строго по очереди** — у pg одно соединение, а ретрай обрыва в `q()` закрывает
   его и обрывал бы параллельные запросы (живьём 2026-12-09). `query_timeout` 30 с — запрос на молча
   оборванном соединении иначе висел бесконечно.
3. Нейросеть: отбор неразобранных `news_items` (до 400) → истории → метки.
4. Сообщения о смене метки у уже отправленных историй, затем срочное (важность 5, ≤2 за сутки МСК).
5. Отчёт: в `news_runs`, пульс в `job_runs`, сообщение в личку.

`digest` (пт 10:17 МСК): до 8 историй за 7 дней без `digest_at` → саммари, где нет → одно-два сообщения.
`llmcheck` (ручной): по запросу к каждой модели цепочек; без записи в БД.

## Ограничения

- X/Twitter и Facebook не читаются (решение D3 в `PLAN.md`).
- Instagram видит только профессиональные аккаунты.
- 7 изданий читаются через RSS-поиск Google News по сайту (ссылки ведут через переадресацию Google):
  6 без своего RSS (AMuS, Speedweek, Bild, The Athletic, AP, De Telegraaf) и RaceFans — его RSS
  отвечает 403 на запросы с серверов GitHub (с ПК — 200).
- С ПК разработчика сеть до сайтов и Supabase нестабильна; надёжность сбора оценивать по прогонам из Actions.
- Платные статьи — только анонс; саммари своими словами + ссылка, без перепечатки.
- Из Linux-песочницы api.telegram.org недоступен — проверка отправки только через Actions или ПК.
