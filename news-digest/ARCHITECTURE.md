# ARCHITECTURE — F1 News Digest

> Целевое устройство. Статус каждой части — в `PLAN.md`; пока ничего не реализовано (2026-12-09).
> Общая архитектура проекта — `../ARCHITECTURE.md`.

## Назначение

Обход источников новостей Ф1 → склейка одной истории из разных источников → метка
достоверности → короткое саммари на русском со ссылками → Telegram.

## Место в проекте

Отдельная папка в том же репозитории. С лигой прогнозов делит только инфраструктуру:

| Общее | Как используется |
|---|---|
| Supabase (Postgres) | свои таблицы `news_*`; таблица `drivers` — только чтение; `job_runs` — журнал прогонов |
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
| `sources.yaml` | список источников: `id, name, type, url, lang, tier` (+ для Instagram — аккаунт) |
| `collectors/<type>.js` | забирает свежие записи источника, возвращает массив в общем формате; сбой одного источника не роняет прогон |
| `pipeline/dedup.js` | отсекает виденное (URL, хэш нормализованного заголовка) |
| `pipeline/llm.js` | клиент: Gemini → фолбэк GitHub Models; JSON-ответы; ретраи 429/5xx |
| `pipeline/triage.js` | пачкой: новость/нет, к какой истории, важность 1–5, опровержение, «ссылается на» |
| `pipeline/label.js` | метка достоверности по правилам `PLAN.md` — чистая функция, покрыта тестами |
| `pipeline/summary.js` | саммари истории на русском |
| `publish/telegram.js` | срочные сообщения, пятничный дайджест, сообщения о смене метки |
| `publish/report.js` | служебный отчёт о прогоне в личку: опрошенные источники и их результат, сколько извлечено на каждом этапе, вызовы LLM, ошибки |
| `run.js` | точка входа: `node run.js collect` / `node run.js digest` |

## Общий формат записи

```js
{ source_id, url, title, text, image_url, published_at, lang, tier }
// tier: 'official' | 'trusted' | 'rumour' | 'signal'
```

## Схема БД (черновик)

```sql
news_items   -- сырые записи из источников
  id, source_id, url unique, title, text, image_url, lang, tier,
  published_at, fetched_at, is_news bool null, story_id → news_stories,
  refers_to text null, is_denial bool

news_stories -- история = кластер записей
  id, title_ru, summary_ru, importance 1..5, label,
  first_seen_at, updated_at, sent_at null, sent_label null
```

RLS включён, политик для `anon`/`authenticated` нет: доступ только у скрипта через
`SUPABASE_DB_URL` (как у остальных `scripts/*`).

## Расписание и запуск

`.github/workflows/news-digest.yml` (Node 20):
- `17 */3 * * *` — `collect`: сбор → отбор → метки → срочное (важность 5, ≤2/день) + смена меток.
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
| `GITHUB_TOKEN` | ✅ (встроенный) | фолбэк GitHub Models, `permissions: models: read` |
| `META_IG_TOKEN`, `META_IG_USER_ID` | ❌ фаза 3 | Instagram Business Discovery |

## Ограничения

- X/Twitter и Facebook не читаются (решение D3 в `PLAN.md`).
- Instagram видит только профессиональные аккаунты.
- Платные статьи — только анонс; саммари своими словами + ссылка, без перепечатки.
- Из Linux-песочницы api.telegram.org недоступен — проверка отправки только через Actions или ПК.
