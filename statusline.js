#!/usr/bin/env node
// Custom status line pro Claude Code.
// Zobrazuje: model | zaplnění kontextu | git větev 🌳worktree ⚠konflikt ±změny ↑↓ | stav prompt cache | AGY agenty | využití limitů (5h/7d) | účet.
'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const C = {
  reset: '\x1b[0m', dim: '\x1b[2m', bold: '\x1b[1m',
  red: '\x1b[31m', green: '\x1b[32m', yellow: '\x1b[33m',
  blue: '\x1b[34m', magenta: '\x1b[35m', cyan: '\x1b[36m', gray: '\x1b[90m',
};
const paint = (color, s) => `${color}${s}${C.reset}`;
const SEP = paint(C.gray, ' │ ');

// Osobní nastavení: <CLAUDE_CONFIG_DIR|~/.claude>/claude-bar.json (přežije aktualizace pluginu),
// starší umístění statusline.config.json vedle skriptu jako fallback (vzor: statusline.config.example.json).
const CFG = (() => {
  const configDir = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  for (const file of [path.join(configDir, 'claude-bar.json'), path.join(__dirname, 'statusline.config.json')]) {
    try { return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, '')); }
    catch { /* další kandidát */ }
  }
  return {};
})();

// Projekty, ve kterých se v liště ukazuje AGY (včetně podsložek). Jinde se procesy vůbec nezjišťují.
const AGY_PROJECTS = CFG.agyProjects || [];

// Rezerva vpravo (Claude Code přidává vlastní okraj); když se pravá část zalamuje, zvyšte.
const RIGHT_MARGIN = CFG.rightMargin ?? 4;

const CONFIG_DIR = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
const CACHE_FILE = path.join(os.tmpdir(), 'claude-statusline-procs.json');
const PROC_TTL_MS = 10_000;

// ---------- helpers ----------
function readTail(file, bytes = 512 * 1024) {
  try {
    const fd = fs.openSync(file, 'r');
    const size = fs.fstatSync(fd).size;
    const start = Math.max(0, size - bytes);
    const buf = Buffer.alloc(size - start);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    return buf.toString('utf8');
  } catch { return ''; }
}

function git(cwd, args) {
  try {
    return execFileSync('git', args, { cwd, timeout: 1500, stdio: ['ignore', 'pipe', 'ignore'], windowsHide: true })
      .toString().trim();
  } catch { return ''; }
}

function fmtDur(sec) {
  sec = Math.max(0, Math.round(sec));
  if (sec >= 3600) return `${Math.floor(sec / 3600)}h${String(Math.floor((sec % 3600) / 60)).padStart(2, '0')}`;
  if (sec >= 60) return `${Math.floor(sec / 60)}m`;
  return `${sec}s`;
}

// 200000 → 200k, 1000000 → 1M, 1500000 → 1.5M
function fmtTokens(n) {
  if (!(n > 0)) return '';
  return n >= 999_500 ? `${Math.round(n / 1e5) / 10}M` : `${Math.round(n / 1000)}k`;
}

// ---------- segments ----------
function segModel(d) {
  return paint(C.bold + C.cyan, d.model?.display_name || d.model?.id || '?');
}

// Zkratky účtů podle e-mailu; neznámý účet se rozliší podle typu předplatného (Team/Enterprise = práce).
// V configu: "accounts": { "email": { "label": "PRÁCE", "color": "blue" } }
const ACCOUNTS = Object.fromEntries(Object.entries(CFG.accounts || {}).map(([email, a]) =>
  [email.toLowerCase(), { label: a.label, color: C[a.color] || C.blue }]));

function segAccount() {
  let acc;
  try {
    const file = process.env.CLAUDE_CONFIG_DIR
      ? path.join(process.env.CLAUDE_CONFIG_DIR, '.claude.json')
      : path.join(os.homedir(), '.claude.json');
    acc = JSON.parse(fs.readFileSync(file, 'utf8')).oauthAccount;
  } catch {}
  if (!acc) return null;
  const known = ACCOUNTS[(acc.emailAddress || '').toLowerCase()];
  if (known) return paint(C.bold + known.color, known.label);
  const work = /team|enterprise/i.test(acc.organizationType || '');
  return work ? paint(C.bold + C.blue, 'PRÁCE') : paint(C.bold + C.magenta, 'OSOBNÍ');
}

// OSC 8 hyperlink (ve Windows Terminalu Ctrl+klik).
const link = (url, text) => `\x1b]8;;${url}\x1b\\${text}\x1b]8;;\x1b\\`;

// Složka, kam si Claude ukládá dočasné soubory této session.
// Novější Claude Code ji posílá ve vstupu (scratchpad_dir) a zakládá jako %TEMP%\claude\s\<id>\scratchpad;
// starší verze ji měly v %TEMP%\claude\<hash>\<session_id>\scratchpad.
function segScratchpad(d) {
  let dir = d.scratchpad_dir && fs.existsSync(d.scratchpad_dir) ? d.scratchpad_dir : null;
  if (!dir && d.session_id) {
    const root = path.join(os.tmpdir(), 'claude');
    try {
      for (const h of fs.readdirSync(root)) {
        const p = path.join(root, h, d.session_id, 'scratchpad');
        if (fs.existsSync(p)) { dir = p; break; }
      }
    } catch {}
  }
  if (!dir) return null;
  return link('file:///' + dir.replace(/\\/g, '/'), paint(C.gray, '📁 tmp'));
}

function segContext(d) {
  const pct = d.context_window?.used_percentage;
  if (pct == null) return null;
  const color = pct >= 80 ? C.red + C.bold : pct >= 50 ? C.yellow : C.gray;
  const size = fmtTokens(d.context_window.context_window_size);
  return paint(color, `ctx ${Math.round(pct)}%`) + (size ? paint(C.gray, ` /${size}`) : '');
}

// Název propojeného worktree (git worktree add), v hlavní kopii null. Bez spouštění gitu:
// ve worktree je .git soubor s "gitdir: <repo>/.git/worktrees/<název>" (submodul má /modules/).
function worktreeName(cwd) {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const file = path.join(dir, '.git');
    try {
      if (fs.statSync(file).isDirectory()) return null;
      const m = fs.readFileSync(file, 'utf8').match(/^gitdir:.*[\\/]worktrees[\\/]([^\\/\r\n]+)/);
      return m ? m[1] : null;
    } catch { /* zkusit nadřazenou složku */ }
    if (path.dirname(dir) === dir) return null;
  }
}

function segGit(d) {
  const cwd = d.workspace?.current_dir || d.cwd || process.cwd();
  // Jedno volání: větev, ahead/behind vůči upstreamu a seznam změněných souborů.
  const out = git(cwd, ['--no-optional-locks', 'status', '--porcelain=v2', '--branch']);
  if (!out) return null;
  let branch = '', ahead = 0, behind = 0, changed = 0, conflicts = 0;
  for (const l of out.split('\n')) {
    if (l.startsWith('# branch.head ')) branch = l.slice(14);
    else if (l.startsWith('# branch.ab ')) [ahead, behind] = l.slice(12).split(' ').map(x => Math.abs(parseInt(x, 10)) || 0);
    else if (l.startsWith('u ')) conflicts++; // nevyřešený konflikt (merge, rebase, cherry-pick, stash pop)
    else if (l && !l.startsWith('#')) changed++;
  }
  if (branch === '(detached)') branch = git(cwd, ['rev-parse', '--short', 'HEAD']) || 'detached';
  let s = paint(conflicts ? C.red + C.bold : C.magenta, `⎇ ${branch}`);
  const tree = worktreeName(cwd);
  if (tree) s += ' ' + paint(C.green, `🌳 ${tree}`);
  if (conflicts) s += ' ' + paint(C.red + C.bold, `⚠  KONFLIKT ×${conflicts}`);
  if (changed) s += ' ' + paint(C.yellow, `±${changed}`);
  if (ahead) s += ' ' + paint(C.cyan, `↑${ahead}`);
  if (behind) s += ' ' + paint(C.red, `↓${behind}`);
  return s;
}

function segCache(d, tail) {
  const nowSec = Date.now() / 1000;
  let warm, ttl, expiresAt;
  const pc = d.prompt_cache;
  if (pc && (pc.caching_observed !== false || pc.expires_at)) {
    warm = pc.warm; ttl = pc.ttl; expiresAt = pc.expires_at;
  } else {
    // Fallback: dopočítat z poslední odpovědi v transcriptu.
    const lines = tail.split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      const l = lines[i];
      if (!l.includes('"type":"assistant"') || l.includes('"isSidechain":true')) continue;
      try {
        const o = JSON.parse(l);
        const u = o.message?.usage;
        if (!u) continue;
        const cc = u.cache_creation || {};
        ttl = (cc.ephemeral_1h_input_tokens > 0) ? '1h' : '5m';
        if (!(u.cache_read_input_tokens || u.cache_creation_input_tokens)) break;
        expiresAt = Date.parse(o.timestamp) / 1000 + (ttl === '1h' ? 3600 : 300);
        break;
      } catch { /* neúplný řádek */ }
    }
  }
  // prompt_cache nemusí obsahovat `warm` – odvodit z expires_at (stejně jako u fallbacku).
  if (warm === undefined && expiresAt) warm = expiresAt > nowSec;
  if (!expiresAt && warm === undefined) return paint(C.gray, '◌ cache –');

  const left = expiresAt ? expiresAt - nowSec : 0;
  if (!warm || left <= 0) return paint(C.red + C.bold, '❄  cache vychladla');
  const total = ttl === '1h' ? 3600 : 300;
  const color = left < total * 0.2 ? C.yellow : C.green;
  return paint(color, `🔥 cache ${fmtDur(left)}`) + paint(C.gray, ` /${ttl || '?'}`);
}

function bar(pct, width = 8) {
  const filled = Math.round(Math.min(100, Math.max(0, pct)) / 100 * width);
  return '█'.repeat(filled) + paint(C.gray, '░'.repeat(width - filled));
}

function limitColor(pct) {
  return pct >= 90 ? C.red + C.bold : pct >= 70 ? C.yellow : C.green;
}

function segLimits(d) {
  const rl = d.rate_limits;
  if (!rl) return null;
  const parts = [];
  const h5 = rl.five_hour;
  if (h5 && h5.used_percentage != null) {
    const pct = h5.used_percentage;
    let s = paint(C.gray, '5h ') + paint(limitColor(pct), bar(pct)) + ' ' + paint(limitColor(pct), `${Math.round(pct)}%`);
    if (h5.resets_at) s += paint(C.gray, `  ↻ ${fmtDur(h5.resets_at - Date.now() / 1000)}`);
    parts.push(s);
  }
  const d7 = rl.seven_day;
  if (d7 && d7.used_percentage != null) {
    parts.push(paint(C.gray, '7d ') + paint(limitColor(d7.used_percentage), `${Math.round(d7.used_percentage)}%`));
  }
  return parts.length ? parts.join(paint(C.gray, ' · ')) : null;
}

// --- AGY: seznam procesů se cachuje do temp souboru (PowerShell je pomalý).
function refreshProcs() {
  const ps = `$ErrorActionPreference='SilentlyContinue';` +
    `$p = Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name;` +
    `@{ts=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(); procs=$p} | ConvertTo-Json -Depth 3 -Compress | ` +
    `Set-Content -Encoding utf8 -Path '${CACHE_FILE}.tmp'; Move-Item -Force '${CACHE_FILE}.tmp' '${CACHE_FILE}'`;
  // Synchronně (detached proces Claude Code po skončení skriptu zabije); max. 1× za PROC_TTL_MS.
  try {
    execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps],
      { timeout: 4000, stdio: 'ignore', windowsHide: true });
  } catch {}
}

function ownClaudePid(sessionId) {
  try {
    const dir = path.join(CONFIG_DIR, 'sessions');
    for (const f of fs.readdirSync(dir)) {
      if (!f.endsWith('.json')) continue;
      try {
        const j = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
        if (j.sessionId === sessionId) return j.pid;
      } catch {}
    }
  } catch {}
  return null;
}

function segAgy(d) {
  if (process.platform !== 'win32') return null;
  const norm = p => String(p || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
  const dir = norm(d.workspace?.project_dir || d.workspace?.current_dir || d.cwd);
  if (!AGY_PROJECTS.some(p => dir === norm(p) || dir.startsWith(norm(p) + '/'))) return null;
  let data = null;
  try { data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8').replace(/^﻿/, '')); } catch {}
  if (!data || Date.now() - data.ts > PROC_TTL_MS) {
    refreshProcs();
    try { data = JSON.parse(fs.readFileSync(CACHE_FILE, 'utf8').replace(/^﻿/, '')); } catch {}
  }
  if (!data?.procs) return null;

  const procs = Array.isArray(data.procs) ? data.procs : [data.procs];
  const byPid = new Map(procs.map(p => [p.ProcessId, p]));
  const agy = procs.filter(p => /^agy(\.exe)?$/i.test(p.Name || ''));
  if (!agy.length) return null;

  const mine = ownClaudePid(d.session_id);
  let supervised = 0;
  for (const a of agy) {
    let cur = byPid.get(a.ParentProcessId), hops = 0;
    while (cur && hops++ < 15) {
      if (cur.ProcessId === mine) { supervised++; break; }
      cur = byPid.get(cur.ParentProcessId);
    }
  }
  const other = agy.length - supervised;
  const parts = [];
  if (supervised) parts.push(paint(C.bold + C.yellow, `👁  AGY ×${supervised} pod dozorem`));
  if (other) parts.push(paint(C.gray, `AGY ×${other} jinde`));
  return parts.join(' ');
}

// ---------- main ----------
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', c => input += c);
process.stdin.on('end', () => {
  let d = {};
  try { d = JSON.parse(input); } catch {}  const tail = d.transcript_path ? readTail(d.transcript_path) : '';
  const left = [segModel(d), segContext(d), segScratchpad(d), segGit(d), segCache(d, tail), segAgy(d)].filter(Boolean).join(SEP);
  const right = [segLimits(d), segAccount()].filter(Boolean).join(SEP);
  if (!right) return process.stdout.write(left);

  // "float: right" – dorovnání mezerami podle šířky terminálu (COLUMNS posílá Claude Code).
  const cols = parseInt(process.env.COLUMNS, 10);
  const gap = cols ? cols - RIGHT_MARGIN - visibleWidth(left) - visibleWidth(right) : -1;
  process.stdout.write(gap >= 3 ? left + ' '.repeat(gap) + right : left + SEP + right);
});

function visibleWidth(s) {
  let w = 0;
  for (const ch of s.replace(/\x1b\]8;;[^\x1b]*\x1b\\/g, '').replace(/\x1b\[[0-9;]*m/g, '')) {
    const cp = ch.codePointAt(0);
    if (cp === 0xFE0F || cp === 0x200D) continue;
    w += cp >= 0x1F000 ? 2 : 1;
  }
  return w;
}
