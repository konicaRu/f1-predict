# Graph Report - f1_predict  (2026-11-20)

## Corpus Check
- cluster-only mode — file stats not available

## Summary
- 1223 nodes · 2154 edges · 74 communities (52 shown, 22 thin omitted)
- Extraction: 96% EXTRACTED · 4% INFERRED · 0% AMBIGUOUS · INFERRED: 77 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `160a3f8d`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- db.ts
- notify.js
- App.tsx
- restore.js
- steps
- joke.ts
- steps
- checks.ts
- 0001_schema.sql
- steps
- steps
- predict.js
- steps
- steps
- snapshot.js
- import/lib.js
- dossier-message.js
- package.json
- scripts
- scripts
- env
- DriftChart.tsx
- compilerOptions
- ref_fs
- autoresults/lib.js
- render-dark-dossier.cjs
- full-backup.js
- telegram/package.json
- runner.js
- backup.js
- rls.test.js
- export.js
- export/package.json
- ref_pg
- guest_access.test.js
- dossier-render.test.js
- encrypted-backup.test.js
- predicted_user_ids.test.js
- scoring.test.js
- ai-player/package.json
- gridbot.test.js
- membership.test.js
- open_race.test.js
- security_grants.test.js
- set_race_result.test.js
- view.test.js
- autoresults/package.json
- dev/package.json
- github-archive.test.js
- compilerOptions
- 0028_watchdog.sql
- 0016_guest_access.sql
- vite-env.d.ts
- 0008_keepalive.sql
- admin-notify/deno.json
- telegram-auth/deno.json
- watchdog/deno.json

## God Nodes (most connected - your core abstractions)
1. `withRetry()` - 22 edges
2. `react` - 22 edges
3. `App()` - 21 edges
4. `q()` - 19 edges
5. `buildDossierMessage()` - 19 edges
6. `react-router-dom` - 18 edges
7. `Predict()` - 17 edges
8. `useAuth()` - 17 edges
9. `main()` - 16 edges
10. `trackEvent()` - 16 edges

## Surprising Connections (you probably didn't know these)
- `public.open_race()` --reads_from--> `drivers`  [EXTRACTED]
  supabase/migrations/0007_open_race.sql → scripts/import/package.json
- `DriftChartProps` --references--> `Driver`  [EXTRACTED]
  src/components/DriftChart.tsx → src/lib/types.ts
- `onAdd()` --calls--> `addDriverToPool()`  [EXTRACTED]
  src/pages/AdminPool.tsx → src/lib/db.ts
- `onOpen()` --calls--> `openRace()`  [EXTRACTED]
  src/pages/Admin.tsx → src/lib/db.ts
- `onClearOut()` --calls--> `setDriverOutReason()`  [EXTRACTED]
  src/pages/AdminPool.tsx → src/lib/db.ts

## Import Cycles
- None detected.

## Communities (74 total, 22 thin omitted)

### Community 0 - "db.ts"
Cohesion: 0.07
Nodes (66): country-flag-icons, DriverChip(), DriverPool(), Flag(), FlagProps, MAP, PredictionSlots(), BADGE (+58 more)

### Community 1 - "notify.js"
Cohesion: 0.07
Nodes (60): assert, empty, race, { test }, { Client }, close(), ensure(), fs (+52 more)

### Community 2 - "App.tsx"
Cohesion: 0.09
Nodes (45): dependencies, country-flag-icons@^1.6.20, react@^18.3.1, react-dom@^18.3.1, react-router-dom@^6.26.0, @supabase/supabase-js@^2.45.0, react, react-dom (+37 more)

### Community 3 - "restore.js"
Cohesion: 0.05
Nodes (43): chunks(), cleanup(), { Client }, compare(), crypto, dbUrl(), fs, parseRestoreRows() (+35 more)

### Community 4 - "steps"
Cohesion: 0.04
Nodes (44): required, outputs, runs-on, steps, timeout-minutes, concurrency, cancel-in-progress, group (+36 more)

### Community 5 - "joke.ts"
Cohesion: 0.09
Nodes (28): buildMessage(), escapeHtml(), isQuietHours(), ResolvedEvent, ADMIN_CHAT_ID, handle(), makeJoke(), askOnce() (+20 more)

### Community 6 - "steps"
Cohesion: 0.05
Nodes (40): if, needs, secrets, uses, GEMINI_API_KEY, MODES, RUN_URL, SUPABASE_DB_URL (+32 more)

### Community 7 - "checks.ts"
Cohesion: 0.10
Nodes (36): clip(), escapeHtml(), evaluate(), Failing, fmtMsk(), GHA_SILENT_HOURS, GRIDBOT_DEADLINE_HOURS, hashText() (+28 more)

### Community 8 - "0001_schema.sql"
Cohesion: 0.08
Nodes (25): predictions_race_idx, public.drivers, public.predictions, public.race_driver_pool, public.races, public.result_changes, public.results, public.users (+17 more)

### Community 9 - "steps"
Cohesion: 0.05
Nodes (38): runs-on, steps, concurrency, cancel-in-progress, group, environment, needs, runs-on (+30 more)

### Community 10 - "steps"
Cohesion: 0.05
Nodes (38): required, concurrency, cancel-in-progress, group, FULL_BACKUP_KEY, SUPABASE_DB_URL, required, jobs (+30 more)

### Community 11 - "predict.js"
Cohesion: 0.13
Nodes (30): askGemini(), { Client }, close(), ensure(), escapeHtml(), fetchJolpica(), fetchWithTimeout(), fs (+22 more)

### Community 12 - "steps"
Cohesion: 0.06
Nodes (30): concurrency, cancel-in-progress, group, EVENT_NAME, RUN_URL, SUPABASE_DB_URL, TELEGRAM_ADMIN_CHAT_ID, TELEGRAM_BOT_TOKEN (+22 more)

### Community 13 - "steps"
Cohesion: 0.07
Nodes (29): runs-on, steps, timeout-minutes, concurrency, cancel-in-progress, group, GOOGLE_SERVICE_ACCOUNT_KEY_PATH, GOOGLE_SHEET_ID (+21 more)

### Community 14 - "snapshot.js"
Cohesion: 0.13
Nodes (24): crypto, { execFileSync }, fs, path, saveArchive(), crypto, decodeSnapshot(), encodeSnapshot() (+16 more)

### Community 15 - "import/lib.js"
Cohesion: 0.18
Nodes (17): deadlineUtc(), check(), driverTeams(), importCalendar(), importDrivers(), importResults(), main(), { Client } (+9 more)

### Community 16 - "dossier-message.js"
Cohesion: 0.20
Nodes (20): buildBannerSvg(), buildDossierCard(), esc(), fs, names, num(), path, person() (+12 more)

### Community 17 - "package.json"
Cohesion: 0.13
Nodes (18): devDependencies, @types/react@^18.3.3, @types/react-dom@^18.3.0, typescript@^5.5.4, vite@^5.4.0, @vitejs/plugin-react@^4.3.1, name, private (+10 more)

### Community 18 - "scripts"
Cohesion: 0.11
Nodes (14): dependencies, pg@^8.13.0, pg, name, private, scripts, all, calendar (+6 more)

### Community 19 - "scripts"
Cohesion: 0.11
Nodes (19): dependencies, pg@^8.13.0, description, pg, name, private, scripts, rebuild (+11 more)

### Community 20 - "env"
Cohesion: 0.11
Nodes (18): RUN_URL, SUPABASE_ANON_KEY, SUPABASE_URL, TELEGRAM_ADMIN_CHAT_ID, TELEGRAM_BOT_TOKEN, jobs, ping, name (+10 more)

### Community 21 - "DriftChart.tsx"
Cohesion: 0.15
Nodes (14): ACCURACY_COLOR, DriftChart(), DriftChartProps, DriftSlot, scoreDriftSlots(), scoreSlot(), SlotAccuracy, closeSlots (+6 more)

### Community 22 - "compilerOptions"
Cohesion: 0.11
Nodes (18): compilerOptions, allowImportingTsExtensions, isolatedModules, jsx, lib, module, moduleResolution, noEmit (+10 more)

### Community 23 - "ref_fs"
Cohesion: 0.12
Nodes (13): fs, original, path, { race, dossier: d }, {Client}, connStr, env, fs (+5 more)

### Community 24 - "autoresults/lib.js"
Cohesion: 0.24
Nodes (14): driverCodeToIdMap(), main(), recheck(), fetchJolpicaResults(), { Client }, close(), ensure(), fs (+6 more)

### Community 25 - "render-dark-dossier.cjs"
Cohesion: 0.13
Nodes (14): esc(), fs, fullName(), names, path, points, { race, dossier: d }, updated (+6 more)

### Community 26 - "full-backup.js"
Cohesion: 0.19
Nodes (14): capture(), { Client }, command(), crypto, fingerprintSQL(), fs, os, path (+6 more)

### Community 27 - "telegram/package.json"
Cohesion: 0.15
Nodes (14): playwright, dependencies, pg@^8.22.0, playwright@1.65.1, pg, name, private, scripts (+6 more)

### Community 28 - "runner.js"
Cohesion: 0.21
Nodes (14): { Client }, connStr(), DUP, ensure(), exec(), fs, isTransient(), main() (+6 more)

### Community 29 - "backup.js"
Cohesion: 0.20
Nodes (13): backupTable(), { Client }, crypto, dbUrl(), fs, main(), path, primaryKey() (+5 more)

### Community 30 - "rls.test.js"
Cohesion: 0.15
Nodes (10): { Client }, connStr, dup, env, fs, notPool, once(), path (+2 more)

### Community 31 - "export.js"
Cohesion: 0.35
Nodes (13): codeFor(), driverCodeMap(), ensureTabs(), exportPredictions(), exportResults(), exportScores(), main(), posHeader() (+5 more)

### Community 32 - "export/package.json"
Cohesion: 0.18
Nodes (12): googleapis, dependencies, googleapis@^173.0.0, pg@^8.22.0, pg, name, private, scripts (+4 more)

### Community 33 - "ref_pg"
Cohesion: 0.24
Nodes (10): main(), { Client }, ensure(), fs, { google }, path, readEnv(), resolveFromRoot() (+2 more)

### Community 34 - "guest_access.test.js"
Cohesion: 0.18
Nodes (8): { Client }, connStr, env, fs, once(), path, perfect, pickRows()

### Community 35 - "dossier-render.test.js"
Cohesion: 0.18
Nodes (9): deliverDossier(), assert, dossier, race, { test }, assert, fs, { test } (+1 more)

### Community 36 - "encrypted-backup.test.js"
Cohesion: 0.29
Nodes (8): crypto, decryptBackup(), encryptBackup(), keyBytes(), assert, crypto, test, main()

### Community 37 - "predicted_user_ids.test.js"
Cohesion: 0.20
Nodes (8): { Client }, connStr, env, fs, once(), path, perfect, pickRows()

### Community 38 - "scoring.test.js"
Cohesion: 0.22
Nodes (10): cases, { Client }, connStr, env, fs, j(), path, rows (+2 more)

### Community 39 - "ai-player/package.json"
Cohesion: 0.22
Nodes (9): dependencies, pg@^8.22.0, pg, name, private, scripts, predict, test (+1 more)

### Community 40 - "gridbot.test.js"
Cohesion: 0.22
Nodes (7): { Client }, connStr, env, fs, once(), path, pickRows()

### Community 41 - "membership.test.js"
Cohesion: 0.22
Nodes (7): {Client}, connStr, env, fs, once(), path, pick()

### Community 42 - "open_race.test.js"
Cohesion: 0.22
Nodes (7): {Client}, connStr, env, fs, once(), path, pick()

### Community 43 - "security_grants.test.js"
Cohesion: 0.22
Nodes (7): { Client }, connStr, env, fs, once(), path, pickRows()

### Community 44 - "set_race_result.test.js"
Cohesion: 0.22
Nodes (7): {Client}, connStr, env, fs, once(), path, pick()

### Community 45 - "view.test.js"
Cohesion: 0.27
Nodes (9): { Client }, connStr, env, fs, once(), path, pickRows(), run() (+1 more)

### Community 46 - "autoresults/package.json"
Cohesion: 0.25
Nodes (8): dependencies, pg@^8.22.0, pg, name, private, scripts, fetch, type

### Community 47 - "dev/package.json"
Cohesion: 0.29
Nodes (7): dependencies, pg@^8.13.0, description, pg, name, private, type

### Community 48 - "github-archive.test.js"
Cohesion: 0.25
Nodes (7): assert, fs, metadata, os, path, tables, test

### Community 49 - "compilerOptions"
Cohesion: 0.25
Nodes (7): compilerOptions, allowSyntheticDefaultImports, composite, module, moduleResolution, skipLibCheck, include

### Community 50 - "0028_watchdog.sql"
Cohesion: 0.60
Nodes (4): job_runs_job_ran_idx, public.job_runs, public.watchdog_incidents, watchdog_incidents_open_key

### Community 51 - "0016_guest_access.sql"
Cohesion: 0.83
Nodes (3): public.app_settings, public.guest_access_enabled(), public.set_guest_access()

## Knowledge Gaps
- **22 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `renderDossierCard()` connect `dossier-render.test.js` to `dossier-message.js`, `telegram/package.json`?**
  _High betweenness centrality (0.018) - this node is a cross-community bridge._
- **Should `db.ts` be split into smaller, more focused modules?**
  _Cohesion score 0.07099080694586313 - nodes in this community are weakly interconnected._
- **Why does `playwright` connect `telegram/package.json` to `dossier-render.test.js`?**
  _High betweenness centrality (0.017) - this node is a cross-community bridge._
- **Should `notify.js` be split into smaller, more focused modules?**
  _Cohesion score 0.07055630936227951 - nodes in this community are weakly interconnected._
- **Why does `googleapis` connect `export/package.json` to `ref_pg`?**
  _High betweenness centrality (0.008) - this node is a cross-community bridge._
- **Should `App.tsx` be split into smaller, more focused modules?**
  _Cohesion score 0.08509615384615385 - nodes in this community are weakly interconnected._
- **Should `restore.js` be split into smaller, more focused modules?**
  _Cohesion score 0.05182443151771549 - nodes in this community are weakly interconnected._