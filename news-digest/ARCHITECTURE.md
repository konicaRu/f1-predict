# ARCHITECTURE — F1 News Digest

> Устройство агента. ✅ — работает, без отметки — запланировано; статус по фазам — в `PLAN.md`.
> Состояние на 2026-12-28: сборщики `rss`, `telegram`, `bluesky`, `x`, дедуп, нейросеть (отбор, истории, саммари),
> метки, срочное, дайджест, отчёт о прогоне; 88 источников; сбор каждый час, тихие часы 21:00–10:00 МСК.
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
    RSS[rss ✅<br/>журналы, сайты команд,<br/>таблоиды, Google News, YouTube]
    TG[telegram ✅<br/>t.me/s/канал]
    BS[bluesky ✅<br/>журналисты]
    XF[x ✅<br/>пилоты, журналисты, фанаты<br/>12 лент за прогон]
    IG[instagram<br/>Business Discovery]
    TW[twitch<br/>клипы, signal]
  end
  C --> N[Нормализация<br/>общий формат]
  N --> D[Дедуп<br/>URL + хэш]
  D --> XL[Посты X по ссылкам ✅<br/>FxEmbed, только новые]
  XL --> V
  V{картинка без<br/>текста?}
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
| `config.json` ✅ | настройки (`report_mode`, `urgent_per_day`, `urgent_importance`, `urgent_max_age_hours`, `max_age_days`, `digest_size`, `triage`), цепочки моделей `llm.triage` / `llm.summary` и источники: `id, name, type, lang, tier, group` + `url` (rss), `channel` (telegram) или `handle` (bluesky), `[via, publisher]` |
| `lib.js` ✅ | БД с ретраем обрывов, пульс `job_runs`, отправка в Telegram (`silent` — ночью) |
| `collectors/<type>.js` | забирает свежие записи источника, возвращает массив в общем формате; сбой одного источника не роняет прогон |
| `collectors/rss.js` ✅ | RSS 2.0 / Atom без зависимостей; чистит HTML/CDATA/сущности; Google News — снимает « - Издание»; YouTube — описание из `media:description`; один повтор на сбой |
| `collectors/bluesky.js` ✅ | лента автора через публичный API `public.api.bsky.app` (без ключей); без ответов и репостов; пост-ссылка → заголовок ссылки |
| `collectors/x.js` ✅ | ленты X через FxEmbed `api.fxtwitter.com/2/profile/{handle}/statuses` (без ключа); только свои посты, цитата дописывается. Лимит общий, поэтому не через `COLLECTORS`: `collectX` читает `x_per_run` лент с паузой 3 с, давно не читанные — первыми (очередь — по полю `tried` в прошлых `news_runs.report`), после двух отказов подряд останавливается; отказ — статус `postponed`, не ошибка. Все ленты молчат 6 прогонов подряд → `xDown`, отчёт владельцу |
| `collectors/telegram.js` ✅ | публичный канал через веб-превью `t.me/s/<channel>` (без ключей); пост → заголовок из первой строки; посты без текста пропускаются |
| `pipeline/dedup.js` ✅ | отсекает старое (`max_age_days`) и виденное (URL без трекинга, хэш заголовка за 7 дней), пишет `news_items`; перед вставкой — `enrich(fresh)` |
| `pipeline/xlinks.js` ✅ | посты X по ссылкам: сборщики кладут `x_links` (x.com, twitter.com, fxtwitter…; в Telegram — из `href`), для новых записей текст поста берётся у FxEmbed `api.fxtwitter.com/2/status/{id}` и дописывается «[X @автор] …» (≤2 на запись, ≤40 запросов за прогон, кэш в прогоне); сбой — запись как есть. Счётчики — `counts.x` в отчёте |
| `pipeline/llm.js` ✅ | цепочка моделей «провайдер:модель» из `config.llm` — три модели Gemini; провайдер `github:` есть, но в цепочках не используется (GitHub Models отвечает «OK»); JSON; счётчики и причины фолбэка для отчёта |
| `pipeline/triage.js` ✅ | пачкой по 40: новость/нет, к какой истории (существующей за 7 дней или новой; история = тема и её прямое развитие), важность 1–5 (≤3 — итоги прошедшей гонки и младшие серии), опровержение, «ссылается на»; затем пересчёт меток затронутых историй |
| `pipeline/label.js` ✅ | метка по правилам `PLAN.md` — чистая функция; независимость по `publisher` |
| `pipeline/summary.js` ✅ | заголовок и саммари истории на русском — только для отправляемых |
| `publish/news.js` ✅ | срочное, смена метки, дайджест; Telegram HTML, источники — кликабельные названия |
| `publish/report.js` ✅ | служебный отчёт о прогоне в личку: опрошенные источники и их результат, сколько извлечено на каждом этапе, вызовы LLM, ошибки |
| `run.js` ✅ | точка входа: `node run.js collect\|digest\|llmcheck [--dry-run]`; реестр `COLLECTORS = { rss, telegram, bluesky }` по `type` источника (ленты X — отдельно, `collectX`) |

## Источники (88, `config.json`)

| Группа (`group`) | Сборщик | Источники | `tier` |
|---|---|---|---|
| `official` | rss | formula1.com, FIA | official |
| `team` | Google News / rss | сайты 11 команд: McLaren, Ferrari, Red Bull, Mercedes, Aston Martin, Alpine, Williams, Racing Bulls, Audi, Cadillac (поиск по домену), Haas (свой RSS) | official |
| `de` | rss / Google News | AMuS, Motorsport-Total, Motorsport-Magazin, Motorsport.com DE, Speedweek, Blick, F1-Insider, Bild | trusted / rumour |
| `en`, `us`, `nl` | rss / Google News | The Race, Autosport, Motorsport.com, BBC, RaceFans, PlanetF1 (signal), RACER, ESPN, The Athletic, AP, De Telegraaf (поиск по заголовкам), Sky Sports F1, RacingNews365 | trusted |
| | | GPblog (Google News, своего RSS нет), Formule1.nl — пересказы | rumour |
| `fr` | rss | L'Équipe | trusted |
| `it` | rss / Google News | Gazzetta (Google News по разделу — свой RSS заброшен с 2023), Corriere dello Sport, Sky Sport Italia (Google News по разделу), AutoRacer.it | trusted |
| | | Formula1.it (пересказы и мнения) | rumour |
| `tabloid` | rss / Google News | Daily Mail, The Sun (поиск по заголовкам), Express | rumour |
| `youtube` | rss (Atom канала) | F1, Ferrari, Red Bull, Mercedes, Aston Martin, Racing Bulls, Haas; Норрис, Леклер, Хэмилтон, Сайнс | official |
| | | Росберг (экс-пилот) | trusted |
| `telegram` | telegram | Simply Formula, F1 Insider, Formula1 (фан), SMRaces | rumour |
| `bluesky` | bluesky | журналисты: Бенсон (BBC), Медланд (RACER), Махер (PlanetF1), Купер | trusted |
| `x` | x | 11 пилотов и Mercedes (official), 8 журналистов (trusted, `publisher` — их издание), formularacers, This is Formula 1 и итальянское издание F1inGenerale (rumour; RSS сайта отвечает 403) | по аккаунту |

`publisher` склеивает разные ленты одного издателя (Motorsport Network: Autosport, Motorsport.com, .de,
Formel1.de), а журналист в Bluesky — к своему изданию (Бенсон → BBC): пост со ссылкой на свою же
статью не считается независимым подтверждением. Не подключены: Facebook (D3), Reddit (закрыт,
ключи по ручному одобрению). Ждут владельца: Twitch (2FA), Instagram (настройка Meta).

## Общий формат записи

```js
{ source_id, url, title, text, image_url, published_at, lang, tier }
// tier: 'official' | 'trusted' | 'rumour' | 'signal'
```

## Схема БД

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
  -- llmcheck в news_runs не пишется (check на mode)
```

Почему `news_runs`, а не `job_runs.errors`: сторож шлёт тревогу на каждую строку `errors[]`;
сбой одного источника — штатная ситуация для отчёта, не для тревоги.

RLS включён, политик для `anon`/`authenticated` нет: доступ только у скрипта через
`SUPABASE_DB_URL` (как у остальных `scripts/*`).

## Расписание и запуск

`.github/workflows/news-digest.yml` (Node 20):
- `17 * * * *` — `collect` каждый час: сбор → отбор → метки; днём ещё смена меток, срочное (важность ≥4,
  ≤2/день) и дайджест недели, если пора (`digestDue`: с пятницы 00:00 МСК, раз в неделю).
  Почему каждый час: GitHub опаздывает с кронами на часы и часть пропускает (12–16.12 из трёх запусков
  в сутки доходил один, ночью). Время сообщений решает код, а не крон.
- Тихие часы 21:00–10:00 МСК (`isQuietHours`): сообщений нет, отложенное уходит первым дневным прогоном.
- `workflow_dispatch` — ручной запуск любого режима.

Каждый прогон → строка в `news_runs` (полный отчёт; дайджест из сбора — своей строкой `digest`) и пульс
в `job_runs` (`news:collect`). Отчёт в личку — режим `errors`: падение, сбой нейросети или источник сломан
3 прогона подряд; не в тихие часы и не чаще раза в сутки МСК (флаг `report.reportSent`).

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
4. Только вне тихих часов: смена метки у уже отправленных историй, срочное (важность ≥4, ≤2 за сутки МСК),
   дайджест недели, если пора.
5. Отчёт: в `news_runs`, пульс в `job_runs`, сообщение в личку — только при проблеме.

Дайджест (из `collect` или ручной `digest`): до 8 историй за 7 дней без `digest_at` → саммари, где нет → одно-два сообщения.
`llmcheck` (ручной): по запросу к каждой модели цепочек; без записи в БД.

## Ограничения

- Facebook не читается (решение D3 в `PLAN.md`).
- X — через FxEmbed, неофициальный посредник: может отключиться в любой день. На деле подряд проходит ~20–27 лент,
  потом до ~15 минут 500/404 на все аккаунты (замер 2026-12-24 с ПК; из GitHub Actions ещё не проверено).
- Instagram видит только профессиональные аккаунты.
- 23 источника читаются через RSS-поиск Google News по сайту: 10 сайтов команд (своего RSS нет — 404/500;
  у Alpine, Ferrari, Racing Bulls, Cadillac записей мало — Google их слабо индексирует) и 13 изданий (ссылки ведут через переадресацию Google):
  без своего RSS — AMuS, Speedweek, Bild, The Athletic, AP, De Telegraaf, The Sun, Express, Gazzetta (свой заброшен), Sky Sport Italia и GPblog (своего нет); RaceFans и
  ESPN — их RSS с серверов GitHub не отдаётся (403 / не RSS), с ПК — работает.
- Telegram: только публичные каналы с веб-превью; посты без текста (фото/видео) пропускаются до vision.
- YouTube: в межсезонье почти одно закулисье — нейросеть отсеивает как «не новость».
- Нейросеть — только Gemini (3.5 Flash-Lite → 3.1 Flash-Lite для отбора; 3.5 Flash → … для саммари);
  503 «high demand» у Google бывает — уходит в следующую модель, причина видна в отчёте.
- С ПК разработчика сеть до сайтов и Supabase нестабильна; надёжность сбора оценивать по прогонам из Actions.
- Платные статьи — только анонс; саммари своими словами + ссылка, без перепечатки.
- Из Linux-песочницы api.telegram.org недоступен — проверка отправки только через Actions или ПК.
