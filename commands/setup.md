---
description: Zapne stavovou lištu claude-bar a přidá přihlášený účet (volitelně --label NÁZEV --color barva)
argument-hint: "[--label PRÁCE] [--color blue|magenta|cyan|green|yellow|red|gray]"
allowed-tools: Bash(node:*)
---

Spusť instalační skript claude-bar a výstup stručně shrň uživateli česky:

!`node "${CLAUDE_PLUGIN_ROOT}/install.js" $ARGUMENTS`

Pokud skript nahradil původní `statusLine`, upozorni na zálohu `settings.json.bak`. Připomeň, že lišta se zobrazí po restartu Claude Code a že pro další účet stačí `/login` a znovu `/kravcik-statusbar:setup`.
