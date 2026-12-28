'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const readline = require('node:readline');
const APPDATA = process.env.APPDATA || path.join(process.env.USERPROFILE || '', 'AppData', 'Roaming');
const CINDY_OWNERS = path.join(APPDATA, 'Cindy', 'owners');

function send(obj) { process.stdout.write(JSON.stringify(obj) + '\n'); }

function findOwnersRoot() {
  try {
    const dirs = fs.readdirSync(CINDY_OWNERS, { withFileTypes: true });
    let best = null, bestScore = -1;
    for (const d of dirs) {
      if (!d.isDirectory()) continue;
      const p = path.join(CINDY_OWNERS, d.name, 'maker-memory');
      if (fs.existsSync(p)) {
        const count = fs.readdirSync(p).length;
        if (count > bestScore) { bestScore = count; best = p; }
      }
    }
    return best;
  } catch { return null; }
}

function normWin(p) { return String(p).replace(/\//g, '\\').toLowerCase().replace(/\\+$/, ''); }

function projectDir(root, projectPath) {
  let entries = [];
  try { entries = fs.readdirSync(root, { withFileTypes: true }); } catch { return null; }
  const target = normWin(projectPath);
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      const meta = JSON.parse(fs.readFileSync(path.join(root, e.name, 'meta.json'), 'utf8'));
      if (meta.absPath && normWin(meta.absPath) === target) return path.join(root, e.name);
    } catch {}
  }
  const hash = crypto.createHash('sha256').update(normWin(projectPath)).digest('hex');
  const dir = path.join(root, '-local-' + hash);
  fs.mkdirSync(dir, { recursive: true });
  const now = new Date().toISOString();
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify({ absPath: projectPath, createdAt: now, lastUsedAt: now }, null, 2));
  return dir;
}

const VALID_TYPES = ['user', 'feedback', 'project', 'reference'];
function yamlSafe(s, max) {
  const clean = String(s || '').replace(/[\r\n]+/g, ' ').replace(/'/g, "''").trim().slice(0, max);
  return "'" + clean + "'";
}
function safeSlug(s) {
  const base = String(s || '').toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '').slice(0, 48);
  return base || 'item';
}
function parseFrontmatter(raw) {
  const m = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!m) return null;
  const fm = {};
  for (const line of m[1].split(/\r?\n/)) {
    const kv = line.match(/^([a-zA-Z]+):\s*(.*)$/);
    if (!kv) continue;
    let v = kv[2].trim();
    if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    else if (v.startsWith('"') && v.endsWith('"')) { try { v = JSON.parse(v); } catch {} }
    fm[kv[1]] = v;
  }
  return { fm, body: m[2].trim() };
}

function renderShard(fm, body) {
  return ['---', 'title: ' + yamlSafe(fm.title, 100), 'description: ' + yamlSafe(fm.description, 200), 'type: ' + fm.type, 'updatedAt: ' + yamlSafe(fm.updatedAt, 40), '---', body.trim(), ''].join('\n');
}
function renderIndex(records) {
  const groups = new Map();
  const sorted = records.slice().sort((a, b) => String(a.fm.type).localeCompare(String(b.fm.type)) || String(a.filename).localeCompare(String(b.filename)));
  for (const r of sorted) {
    const t = VALID_TYPES.includes(r.fm.type) ? r.fm.type : 'project';
    if (!groups.has(t)) groups.set(t, []);
    groups.get(t).push(r);
  }
  const out = ['# Memory Index', ''];
  let count = 0;
  for (const t of CURATED) {
    const list = groups.get(t);
    if (!list || !list.length) continue;
    out.push('## ' + t);
    for (const r of list) {
      const d = /^\d{4}-\d{2}-\d{2}/.exec(r.fm.updatedAt || '')?.[0];
      out.push('- [' + r.filename + '] ' + r.fm.title + ' — ' + r.fm.description + (d ? ' (' + d + ')' : ''));
      count++;
    }
    out.push('');
  }
  if (!count) out.push('_(empty — no memories saved yet)_', '');
  return out.join('\n');
}
const CURATED = ['user', 'feedback', 'project', 'reference'];

function loadAll(dir) {
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith('.md') || name === 'MEMORY.md' || !/^project_[a-z0-9-]+\.md$/i.test(name)) continue;
    try {
      const parsed = parseFrontmatter(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (parsed && parsed.fm.title) out.push({ filename: name, fm: parsed.fm, body: parsed.body });
    } catch {}
  }
  return out;
}

async function syncNative({ project, notes = [], staleFiles = [] }) {
  const root = findOwnersRoot();
  if (!root) return { ok: false, error: 'native_root_not_found' };
  const dir = projectDir(root, project);
  if (!dir) return { ok: false, error: 'project_dir_failed' };
  const existing = loadAll(dir);
  const results = [];
  for (const n of notes) {
    if (!n || typeof n.text !== 'string' || !n.text.trim()) continue;
    let filename = typeof n.nativeFile === 'string' && /^project_[a-z0-9-]+\.md$/i.test(n.nativeFile) ? n.nativeFile : null;
    // Reuse an existing record with near-identical text to avoid duplicates.
    const norm = s => String(s).replace(/\s+/g, '').toLowerCase();
    const dup = existing.find(r => norm(r.body) === norm(n.text) || norm(r.body).includes(norm(n.text).slice(0, 25)));
    if (!filename && dup) filename = dup.filename;
    if (!filename) {
      const slug = safeSlug(n.slug || n.text.slice(0, 32));
      filename = 'project_' + slug + '.md';
      let i = 2;
      while (existing.some(r => r.filename === filename) && !results.some(r => r.filename === filename)) {
        filename = 'project_' + slug.slice(0, 40) + '-' + i++ + '.md';
      }
    }
    const prev = existing.find(r => r.filename === filename);
    const nowIso = new Date().toISOString();
    const body = n.text.trim();
    const title = (n.title || body.slice(0, 30)).replace(/[\r\n]+/g, ' ').slice(0, 60);
    const desc = (n.description || body.slice(0, 90)).replace(/[\r\n]+/g, ' ').slice(0, 120);
    const fm = { title, description: desc, type: 'project', updatedAt: nowIso };
    const raw = renderShard(fm, body);
    const tmp = path.join(dir, '.tmp-' + process.pid + '-' + Math.random().toString(16).slice(2) + '.md');
    fs.writeFileSync(tmp, raw, 'utf8');
    fs.renameSync(tmp, path.join(dir, filename));
    const rec = { filename, fm, body };
    const idx = existing.findIndex(r => r.filename === filename);
    if (idx >= 0) existing[idx] = rec; else existing.push(rec);
    results.push({ id: n.id, filename, updated: !!prev });
  }
  for (const fn of staleFiles) {
    if (typeof fn !== 'string' || !/^project_[a-z0-9-]+\.md$/i.test(fn)) continue;
    if (results.some(r => r.filename === fn)) continue;
    try { fs.unlinkSync(path.join(dir, fn));
      const idx = existing.findIndex(r => r.filename === fn);
      if (idx >= 0) existing.splice(idx, 1);
    } catch {}
  }
  // Rebuild MEMORY.md from all valid records on disk.
  const allRecords = loadAll(dir);
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), renderIndex(allRecords), 'utf8');
  let ftsUpdated = false, ftsError = '';
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'fts.db'));
    try {
      db.exec('PRAGMA busy_timeout = 3000;');
      db.exec("CREATE VIRTUAL TABLE IF NOT EXISTS memory_fts USING fts5(filename UNINDEXED, type UNINDEXED, title, description, body, tokenize='porter unicode61');");
      const del = db.prepare('DELETE FROM memory_fts WHERE filename = ?');
      const ins = db.prepare('INSERT INTO memory_fts(filename, type, title, description, body) VALUES (?, ?, ?, ?, ?)');
      for (const r of allRecords) {
        del.run(r.filename);
        ins.run(r.filename, r.fm.type || 'project', String(r.fm.title || ''), String(r.fm.description || ''), r.body || '');
      }
      for (const fn of staleFiles) {
        if (typeof fn === 'string' && /^project_[a-z0-9-]+\.md$/i.test(fn)) del.run(fn);
      }
      ftsUpdated = true;
    } finally { db.close(); }
  } catch (e) { ftsError = String(e.message || e).slice(0, 120); }
  return { ok: true, dir, results, ftsUpdated, ftsError };
}

async function deleteNative({ project, filename }) {
  const root = findOwnersRoot();
  if (!root) return { ok: false };
  const dir = projectDir(root, project);
  if (!dir || typeof filename !== 'string' || !/^project_[a-z0-9-]+\.md$/i.test(filename)) return { ok: false };
  try { fs.unlinkSync(path.join(dir, filename)); } catch {}
  const allRecords = loadAll(dir);
  fs.writeFileSync(path.join(dir, 'MEMORY.md'), renderIndex(allRecords), 'utf8');
  try {
    const { DatabaseSync } = require('node:sqlite');
    const db = new DatabaseSync(path.join(dir, 'fts.db'));
    try { db.exec('PRAGMA busy_timeout = 3000;'); db.prepare('DELETE FROM memory_fts WHERE filename = ?').run(filename); }
    finally { db.close(); }
  } catch {}
  return { ok: true };
}

readline.createInterface({ input: process.stdin }).on('line', async line => {
  let req;
  try { req = JSON.parse(line); } catch { return; }
  if (req.method === 'sync-native') {
    try { send({ jsonrpc: '2.0', id: req.id, result: await syncNative(req.params || {}) }); }
    catch (e) { send({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message: String(e.message || e) } }); }
    return;
  }
  if (req.method === 'delete-native') {
    try { send({ jsonrpc: '2.0', id: req.id, result: await deleteNative(req.params || {}) }); }
    catch (e) { send({ jsonrpc: '2.0', id: req.id, error: { code: -32000, message: String(e.message || e) } }); }
    return;
  }
  send({ jsonrpc: '2.0', id: req.id, error: { code: -32601, message: 'Method not found' } });
});
