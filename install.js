#!/usr/bin/env node
// Instalace claude-bar:
//   node install.js                      – zapíše statusLine do settings.json a přidá přihlášený účet do configu
//   node install.js --label PRÁCE --color blue   – vlastní popisek/barva pro právě přihlášený účet
//   node install.js --config-dir <cesta> – jiný profil Claude Code (výchozí: CLAUDE_CONFIG_DIR nebo ~/.claude)
//   node install.js --sync               – jen opraví cestu ve statusLine, pokud už ukazuje na claude-bar, a na Windows spustí MSYS keeper (SessionStart hook pluginu)
// Spusťte znovu po přihlášení k dalšímu účtu (/login) – přidá ho do seznamu.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');

const COLORS = ['blue', 'magenta', 'cyan', 'green', 'yellow', 'red', 'gray'];

const args = process.argv.slice(2);
const opt = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
if (args.includes('--help') || args.includes('-h')) {
  console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 7).map(l => l.replace(/^\/\/ ?/, '')).join('\n'));
  process.exit(0);
}
const syncOnly = args.includes('--sync');

const configDir = path.resolve(opt('--config-dir') || process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'));
const settingsFile = path.join(configDir, 'settings.json');
// Výchozí profil (~/.claude) má účet v ~/.claude.json, vlastní profily (CLAUDE_CONFIG_DIR) uvnitř své složky.
const isDefaultDir = path.resolve(configDir).toLowerCase() === path.join(os.homedir(), '.claude').toLowerCase();
const accountFile = isDefaultDir ? path.join(os.homedir(), '.claude.json') : path.join(configDir, '.claude.json');
// Config leží v profilu Claude Code, ne vedle skriptu – složka pluginu se při aktualizaci mění.
const barConfigFile = path.join(configDir, 'claude-bar.json');
const legacyConfigFile = path.join(__dirname, 'statusline.config.json');
const exampleFile = path.join(__dirname, 'statusline.config.example.json');

const readJson = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); }
  catch (e) { if (e.code === 'ENOENT') return fallback; throw new Error(`Nelze načíst ${file}: ${e.message}`); }
};
const writeJson = (file, data) => fs.writeFileSync(file, JSON.stringify(data, null, 2) + '\n');

// 0) Windows: MSYS keeper.
// Claude Code na Windows pouští statusLine (i hooky) přes Git Bash. Když mezi spuštěními bash.exe neběží žádný
// jiný MSYS proces, sdílená paměť runtime se pokaždé zakládá znovu a souběžné starty ji umí „otrávit“ – každý další
// bash pak padá s `fatal error - add_item (…) failed, errno 1` (anthropics/claude-code#95755,
// msys2/msys2-runtime#333). Jeden trvale běžící MSYS proces (`sleep.exe infinity`) drží sdílenou paměť naživu.
// Spouští se přes WMI (Win32_Process.Create), takže nepatří do stromu procesů Claude Code a přežije konec session.
function findMsysSleep() {
  const roots = [];
  const bashPath = process.env.CLAUDE_CODE_GIT_BASH_PATH;
  if (bashPath) roots.push(path.join(path.dirname(bashPath), '..'), path.dirname(path.dirname(bashPath)));
  for (const base of [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Programs')]) {
    if (base) roots.push(path.join(base, 'Git'));
  }
  for (const root of roots) {
    for (const p of [path.join(root, 'usr', 'bin', 'sleep.exe'), path.join(root, 'bin', 'sleep.exe')]) {
      if (fs.existsSync(p)) return path.resolve(p);
    }
  }
  return null;
}

function ensureMsysKeeper() {
  if (process.platform !== 'win32') return null;
  const sleepExe = findMsysSleep();
  if (!sleepExe) return null; // bez Git Bash Claude Code používá PowerShell – keeper není potřeba
  const q = s => s.replace(/'/g, "''");
  const ps = `$ErrorActionPreference='Stop';` +
    `$k = Get-CimInstance Win32_Process -Filter "Name='sleep.exe'" | Where-Object { $_.CommandLine -match 'sleep(\\.exe)?"?\\s+infinity' };` +
    `if ($k) { 'running' } else {` +
    ` $r = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{ CommandLine = '"${q(sleepExe)}" infinity'; CurrentDirectory = '${q(os.homedir())}' };` +
    ` if ($r.ReturnValue -eq 0) { 'started' } else { 'failed ' + $r.ReturnValue } }`;
  try {
    return require('child_process').execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { timeout: 8000, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true }).toString().trim();
  } catch { return 'failed'; }
}

// 1) settings.json → statusLine
const command = `node "${path.join(__dirname, 'statusline.js').replace(/\\/g, '/')}"`;
// refreshInterval: odpočty cache a limitů běží i bez nových zpráv. Na Windows je bezpečný díky MSYS keeperu (viz výše).
const statusLine = { type: 'command', command, refreshInterval: 15 };

if (syncOnly) {
  // Plugin po aktualizaci leží v nové složce: přepíšeme jen statusLine, která už ukazuje na claude-bar.
  // Cizí statusLine (nebo žádnou) nikdy nezakládáme ani nepřepisujeme. Ostatní pole (refreshInterval…) necháváme.
  try {
    const settings = readJson(settingsFile, null);
    const cur = settings?.statusLine?.command;
    if (typeof cur === 'string' && /(claude-bar|kravcik-statusbar).*statusline\.js/i.test(cur.replace(/\\/g, '/'))) {
      ensureMsysKeeper();
      if (cur !== command) {
        settings.statusLine = { ...settings.statusLine, command };
        writeJson(settingsFile, settings);
      }
    }
  } catch { /* hook nesmí rozbít start session */ }
  process.exit(0);
}

fs.mkdirSync(configDir, { recursive: true });
const settings = readJson(settingsFile, {});
if (JSON.stringify(settings.statusLine) === JSON.stringify(statusLine)) {
  console.log(`✓ ${settingsFile}: statusLine už je nastavená`);
} else {
  if (fs.existsSync(settingsFile)) fs.copyFileSync(settingsFile, settingsFile + '.bak');
  if (settings.statusLine) console.log(`! Původní statusLine nahrazena (záloha: ${settingsFile}.bak):\n  ${JSON.stringify(settings.statusLine)}`);
  settings.statusLine = statusLine;
  writeJson(settingsFile, settings);
  console.log(`✓ ${settingsFile}: statusLine → ${command}`);
}

const keeper = ensureMsysKeeper();
if (keeper) console.log(keeper.startsWith('failed')
  ? `! MSYS keeper se nepodařilo spustit (${keeper}) – při potížích s Git Bash odeberte refreshInterval ze statusLine`
  : `✓ MSYS keeper (sleep.exe infinity) ${keeper === 'started' ? 'spuštěn' : 'už běží'}`);

// 2) claude-bar.json → přihlášený účet (při prvním běhu převezme starší statusline.config.json)
const isNew = !fs.existsSync(barConfigFile);
const cfg = readJson(barConfigFile, null) || readJson(legacyConfigFile, null) || { accounts: {}, agyProjects: [], rightMargin: 4 };
cfg.accounts = cfg.accounts || {};
if (isNew && !fs.existsSync(legacyConfigFile) && fs.existsSync(exampleFile)) {
  // z příkladu převezmeme jen strukturu, ne ukázkové e-maily/cesty
  const ex = readJson(exampleFile, {});
  cfg.rightMargin = ex.rightMargin ?? 4;
}

const acc = readJson(accountFile, {}).oauthAccount;
if (!acc?.emailAddress) {
  console.log(`! Nenalezen přihlášený účet v ${accountFile} – přihlaste se v Claude Code (/login) a spusťte instalaci znovu.`);
} else {
  const email = acc.emailAddress.toLowerCase();
  const work = /team|enterprise/i.test(acc.organizationType || '');
  const prev = cfg.accounts[email];
  const label = opt('--label') || prev?.label || (work ? 'PRÁCE' : 'OSOBNÍ');
  let color = opt('--color') || prev?.color || (work ? 'blue' : 'magenta');
  if (!COLORS.includes(color)) { console.log(`! Neznámá barva "${color}", použita blue (možnosti: ${COLORS.join(', ')})`); color = 'blue'; }
  cfg.accounts[email] = { label, color };
  console.log(`✓ Účet ${email} → ${label} (${color})${acc.organizationName ? `, organizace ${acc.organizationName}` : ''}`);
}
writeJson(barConfigFile, cfg);
console.log(`✓ ${barConfigFile}${isNew ? ' vytvořen' : ' aktualizován'}`);
console.log('\nHotovo. Lišta se zobrazí po restartu Claude Code.');
console.log('Další účet: přihlaste se přes /login a spusťte znovu, např.: node install.js --label OSOBNÍ --color magenta');
