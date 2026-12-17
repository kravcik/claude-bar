# claude-bar

Vlastní stavová lišta pro [Claude Code](https://code.claude.com/docs/en/statusline) — na jednom řádku ukazuje model, zaplnění kontextu, scratchpad, git stav, odpočet prompt cache, běžící agenty AGY, limity předplatného a přihlášený účet.

![Ukázka claude-bar ve Windows Terminalu](docs/statusline.svg)

## Co lišta ukazuje

![Přehled bloků stavové lišty](docs/blocks.svg)

| # | Blok | Význam a barvy |
| :-: | :--- | :--- |
| **1** | `Opus 5.5` | Aktivní model (`model.display_name`, případně `model.id`) — **azurově** tučně. |
| **2** | `ctx 34% /1M` | Zaplnění kontextového okna (`context_window.used_percentage`) a za lomítkem jeho velikost (`context_window_size`, např. `200k`, `400k`, `1M`). **Šedá** `< 50 %`, **žlutá** `≥ 50 %`, **červená** `≥ 80 %` (čas na `/compact` nebo novou session). |
| **3** | `📁 tmp` | Klikací odkaz (OSC 8, ve Windows Terminalu `Ctrl+klik`) na scratchpad složku aktuální session (`scratchpad_dir` ze vstupu Claude Code, typicky `%TEMP%\claude\s\<id>\scratchpad`; u starších verzí `%TEMP%\claude\<hash>\<session_id>\scratchpad`), kam si Claude odkládá dočasné soubory. Zobrazí se jen tehdy, když složka existuje. |
| **4** | `⎇ větev ±2 ↑1 ↓3`<br>`⎇ větev 🌳 worktree`<br>`⎇ větev ⚠  KONFLIKT ×2` | Aktuální git větev (fialově; u detached HEAD krátký hash). `🌳 název` (**zeleně**) = pracujete v propojeném git worktree (`git worktree add`, `claude --worktree`), ne v hlavní kopii repozitáře. Při nevyřešeném konfliktu (merge, rebase, cherry-pick, stash pop) větev **zčervená** a přibude `⚠  KONFLIKT ×N` s počtem konfliktních souborů; zmizí, jakmile je vyřešíte a označíte přes `git add`. `±N` ostatní necommitnuté soubory (**žlutě**), `↑N` nepushnuté commity (**azurově**), `↓N` commity na remote ke stažení (**červeně** — porovnává s posledním `git fetch`, lišta sama nefetchuje). Vše z jednoho volání `git status --porcelain=v2 --branch`, worktree se pozná ze souboru `.git`. |
| **5** | `🔥 cache 40m /1h`<br>`❄ cache vychladla` | Zbývající čas do vychladnutí prompt cache a její TTL (`5m` / `1h`). **Zelená** OK, **žlutá** pod `20 %` TTL, **červená** (`❄ cache vychladla`) = cache vypršela a další zpráva nebude za levnější cache tokeny (před prvním dotazem `◌ cache –`). Čte `prompt_cache` (`warm`, `ttl`, `expires_at`), jako fallback dopočítává z transcriptu. |
| **6** | `👁 AGY ×1 pod dozorem`<br>`AGY ×1 jinde` | Běžící agenti AGY (Google Antigravity CLI, `agy.exe`). **Žlutě** „pod dozorem“ = spustila je právě tato session Claude (dohledává se strom procesů k PID session ze `<config>/sessions/<pid>.json`); **šedě** „jinde“ = spustil je někdo jiný. Jen Windows, jen v projektech z `agyProjects`; seznam procesů se cachuje na `10 s`. |
| **7** | `5h ██░░░░░░ 24% ↻ 2h12 · 7d 41%` | Zarovnáno doprava podle `COLUMNS`. Využití 5h limitu jako progress bar (**zelená** `< 70 %`, **žlutá** `≥ 70 %`, **červená** `≥ 90 %`), za `↻` čas do resetu, `7d` týdenní limit (`rate_limits`). Zobrazuje se jen u předplatného Pro / Max / Team. |
| **8** | `PRÁCE` / `OSOBNÍ` | Přihlášený účet z `oauthAccount` v `<CLAUDE_CONFIG_DIR>/.claude.json`, resp. `~/.claude.json`. Podle e-mailu v configu, jinak podle typu organizace (`Team`/`Enterprise` = modře `PRÁCE`, ostatní fialově `OSOBNÍ`). |

## Instalace

**Požadavky:** Node.js 18+, `git`.

### Jako plugin (doporučeno)

**1. Přidejte marketplace** (jednorázově) — v Claude Code do promptu:

```
/plugin marketplace add kravcik/claude-bar
```

**2. Nainstalujte plugin** (a zvolte scope):

```
/plugin install kravcik-statusbar@kravcik
```

Z shellu totéž přes `claude plugin marketplace add kravcik/claude-bar` a `claude plugin install kravcik-statusbar@kravcik`. V desktopové aplikaci: **+** vedle promptu → **Plugins** → **Add marketplace** `kravcik/claude-bar` → **Add plugin**.

**3. Lištu zapněte a nastavte účet** (volitelně s `--label` / `--color`):

```
/kravcik-statusbar:setup
```

> Samotná instalace pluginu lištu **nezapne** — bez kroku 3 se nic nezobrazí. Setup zapíše `statusLine` do `settings.json` (původní nastavení zálohuje do `settings.json.bak`) a přidá přihlášený účet do `claude-bar.json`.

**4. Restartujte Claude Code** — lišta se zobrazí až po restartu.

Další účet: přihlaste se přes `/login` a spusťte znovu `/kravcik-statusbar:setup`, např. s `--label OSOBNÍ --color magenta`.

Plugin při každém startu session (hook `SessionStart`) přesměruje `statusLine` na aktuální verzi pluginu, takže lišta funguje i po aktualizacích. Cizí `statusLine` nikdy sám nepřepíše — to dělá jen `/kravcik-statusbar:setup`.

### Z klonu repozitáře (`install.js`)

```bash
git clone https://github.com/kravcik/claude-bar.git
cd claude-bar
node install.js
```

Instalační skript:
- zapíše `statusLine` (s `refreshInterval: 15`) do `~/.claude/settings.json` (případně do `<CLAUDE_CONFIG_DIR>/settings.json`) a před úpravou vytvoří zálohu `settings.json.bak`,
- přidá právě přihlášený účet do `<CLAUDE_CONFIG_DIR|~/.claude>/claude-bar.json` (popisek `PRÁCE`/`OSOBNÍ` odhadne podle typu předplatného).

> Do `settings.json` se zapíše absolutní cesta k `statusline.js` — složku po instalaci nepřesouvejte (nebo spusťte `node install.js` znovu).

Volitelné přepínače:

```bash
node install.js --label PRÁCE --color blue
node install.js --config-dir C:/cesta/k/jinemu-profilu
```

Používáte více účtů? Přihlaste se v Claude Code přes `/login` k dalšímu účtu a spusťte `node install.js` znovu (např. `node install.js --label OSOBNÍ --color magenta`) — účet se doplní do `claude-bar.json`. Lišta se zobrazí po restartu Claude Code.

### Ruční instalace (alternativa)

1. Zkopírujte `statusline.config.example.json` do `~/.claude/claude-bar.json` (nebo `<CLAUDE_CONFIG_DIR>/claude-bar.json`) a upravte podle sebe.
2. Do `~/.claude/settings.json` (nebo `<CLAUDE_CONFIG_DIR>/settings.json`) přidejte:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node C:/cesta/k/claude-bar/statusline.js",
    "refreshInterval": 15
  }
}
```

`refreshInterval: 15` zajišťuje, že odpočet prompt cache a limitů běží každých 15 s i bez nových zpráv.

#### Windows: MSYS keeper

Na Windows Claude Code spouští status line (i hooky) přes Git Bash. Když mezi spuštěními `bash.exe` neběží žádný jiný MSYS proces, umí časté souběžné starty „otrávit“ sdílenou paměť MSYS runtime. Každý další bash (nástroje, hooky, `git` přes ssh) pak padá s `fatal error - add_item (…) failed, errno 1`, dokud neskončí všechny MSYS procesy (viz [anthropics/claude-code#95755](https://github.com/anthropics/claude-code/issues/95755)). Bez `refreshInterval` se to stává méně často, ale problém nezmizí.

claude-bar proto při instalaci a při každém startu session spustí jeden trvale běžící MSYS proces, `…\Git\usr\bin\sleep.exe infinity` (pokud ještě neběží). Ten drží sdílenou paměť naživu. Spouští se přes WMI, takže nepatří do stromu procesů Claude Code a přežije konec session. Nemá okno a prakticky nic nespotřebovává. Ukončit ho můžete kdykoli (`Stop-Process -Name sleep`), další session ho spustí znovu.

Pokud už je Git Bash zaseknutý, ukončete všechny MSYS procesy (`bash.exe`, `sh.exe`, `sleep.exe`, `ssh.exe`…). Při dalším startu session se keeper spustí znovu.

## Konfigurace

Osobní nastavení patří do `claude-bar.json` v profilu Claude Code (`~/.claude/claude-bar.json`, případně `<CLAUDE_CONFIG_DIR>/claude-bar.json`) — mimo složku pluginu, takže přežije aktualizace. Starší `statusline.config.json` vedle `statusline.js` se stále načte jako záloha a `install.js` ho při prvním spuštění převezme.

| Klíč | Význam |
| :--- | :--- |
| `accounts` | Mapování e-mailu na `{ "label", "color" }`. Dostupné barvy: `blue`, `magenta`, `cyan`, `green`, `yellow`, `red`, `gray`. |
| `agyProjects` | Cesty k projektům (včetně jejich podsložek), kde se má detekovat AGY. Mimo ně se procesy vůbec nezjišťují. |
| `rightMargin` | Rezerva vpravo v počtu sloupců (výchozí `4`). Zvyšte, pokud se pravá část lišty zalamuje na další řádek. |

Ukázka ([`statusline.config.example.json`](statusline.config.example.json)):

```json
{
  "accounts": {
    "jan.novak@firma.cz": { "label": "PRÁCE", "color": "blue" },
    "jan.novak@gmail.com": { "label": "OSOBNÍ", "color": "magenta" }
  },
  "agyProjects": [
    "C:/xampp/htdocs/muj-projekt"
  ],
  "rightMargin": 4
}
```

## Poznámky a omezení

- Vestavěnou patičku Claude Code (např. *„auto mode on“*) lišta nepřepíše.
- Detekce AGY funguje jen na Windows (volá PowerShell, trvá ~1 s, ale díky 10s cache v temp souboru se spouští maximálně jednou za 10 s a jen v projektech z `agyProjects`).
- Klikací odkaz `📁 tmp` vyžaduje terminál s podporou OSC 8 (Windows Terminal ji podporuje přes `Ctrl+klik`).
- Běžná doba běhu lišty je přibližně **0,15–0,35 s**.
