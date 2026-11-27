# Understand Anything — автоматическое обновление карты

Пользователь разрешил автоматическое инкрементальное обновление карты проекта после Git-коммитов. Настройка: `.ua/config.json`, поле `autoUpdate`.

При начале работы, а также после успешного `git commit`, `git merge`, `git cherry-pick` или `git rebase`:

1. Если `autoUpdate` не равно `true` или отсутствует `.ua/meta.json`, ничего не запускать.
2. Сравнить `git rev-parse HEAD` с `gitCommitHash` из `.ua/meta.json`. При совпадении ничего не запускать.
3. Если HEAD изменился, прочитать и выполнить `.ua/tooling/understand-anything/understand-anything-plugin/hooks/auto-update-prompt.md`. Корень плагина — `.ua/tooling/understand-anything/understand-anything-plugin`; не искать глобальную установку, если эта папка доступна.
4. Обновлять карту на русском без отдельного подтверждения. Соблюдать `.ua/.understandignore`, проверки символов и порядок сохранения базовой линии. При ошибке сохранить предыдущую опубликованную карту и сообщить о сбое; не отмечать её актуальной.

Это правило действует в сессиях агента. Обычный Git-коммит вне агента не запускает ИИ-анализ; такой коммит будет обнаружен при следующей сессии. Не создавать коммиты автоматически ради сохранения самой карты.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- When graphify-out/graph.json exists, run `graphify query "<question>"` before your first grep, search or source-file read for a codebase question, and put this rule in every subagent prompt that explores code. Read raw files only for lines the graph or an earlier read already located. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. When the answer is under a Markdown heading, `graphify section "<heading>"` prints that section's text, so the .md need not be opened. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- A committed graphify-out/graph.json is rewritten whole on every build, so a large diff to it in a pull request is expected. Do not flag it as churn or suggest skipping the graph rebuild or its hooks.
