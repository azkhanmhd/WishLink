import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import express from 'express';
import 'dotenv/config';
import worker from './src/worker/index.js';
import { generatePublicSlug } from './src/worker/crypto.js';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)));
const dataDir = path.join(projectRoot, 'data');
const storageDir = path.join(dataDir, 'uploads');
const databasePath = path.join(dataDir, 'wishlink.sqlite');
const port = Number(process.env.PORT || 8787);
const host = process.env.HOST || '0.0.0.0';

await fsp.mkdir(storageDir, { recursive: true });
const db = new DatabaseSync(databasePath);
db.exec('PRAGMA journal_mode = WAL;');

function initializeDatabase() {
  const current = Number(db.prepare('PRAGMA user_version').get().user_version || 0);
  if (current > 0) return;
  db.exec(`
    CREATE TABLE IF NOT EXISTS wishes (
      id TEXT PRIMARY KEY, public_slug TEXT UNIQUE, status TEXT NOT NULL DEFAULT 'draft', owner_token_hash TEXT NOT NULL,
      recipient_name TEXT NOT NULL, relation TEXT NOT NULL, vibe TEXT NOT NULL, message TEXT,
      photo_keys TEXT NOT NULL DEFAULT '[]', photo_bytes INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL, layout_key TEXT NOT NULL DEFAULT 'polaroid',
      template_id TEXT, reasons_json TEXT NOT NULL DEFAULT '[]', sender_name TEXT NOT NULL DEFAULT 'Someone special',
      html_template TEXT, external_photo_url TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_wishes_expires ON wishes (expires_at);
    CREATE INDEX IF NOT EXISTS idx_wishes_status ON wishes (status);
    CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, value INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT, wish_id TEXT NOT NULL, reason TEXT,
      reporter_ip_hash TEXT NOT NULL, created_at INTEGER NOT NULL, resolved INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_reports_resolved ON reports (resolved);
    CREATE TABLE IF NOT EXISTS sounds (
      id TEXT PRIMARY KEY, title TEXT NOT NULL, r2_key TEXT NOT NULL, size_bytes INTEGER NOT NULL DEFAULT 0,
      mime_type TEXT NOT NULL, license_note TEXT, is_active INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS templates (
      id TEXT PRIMARY KEY, label TEXT NOT NULL, accent_color TEXT NOT NULL, card_style TEXT NOT NULL,
      confetti_json TEXT NOT NULL DEFAULT '[]', audio_id TEXT NOT NULL, og_image_key TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 0, sort_order INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL,
      html_template TEXT
    );
    INSERT OR IGNORE INTO counters (key, value) VALUES
      ('stored_bytes', 0), ('wishes_published', 0), ('wishes_opened', 0), ('create_own_taps', 0), ('community_joins', 0);
    INSERT OR IGNORE INTO sounds (id, title, r2_key, size_bytes, mime_type, license_note, is_active, created_at) VALUES
      ('s-001', 'Lofi Polaroid Sound', 'wishes/sounds/polaroid-lofi.wav', 102400, 'audio/wav', 'CC-BY-SA 4.0', 1, unixepoch('now')),
      ('s-002', 'Hyperpop Y2K Sound', 'wishes/sounds/y2k-hyperpop.wav', 102400, 'audio/wav', 'CC-BY-NC 4.0', 1, unixepoch('now')),
      ('s-003', 'Synthwave Neon Sound', 'wishes/sounds/neon-synthwave.wav', 102400, 'audio/wav', 'CC-BY-SA 4.0', 1, unixepoch('now')),
      ('s-004', 'Soft Piano Cinema Sound', 'wishes/sounds/cinema-piano.wav', 102400, 'audio/wav', 'CC-BY-SA 4.0', 1, unixepoch('now'));
    INSERT OR IGNORE INTO templates (id, label, accent_color, card_style, confetti_json, audio_id, og_image_key, is_active, sort_order, created_at) VALUES
      ('t-001', 'Romantic Polaroid', '#ff6b9d', 'polaroid', '["polaroid.svg"]', 's-001', '/og/polaroid.svg', 1, 1, unixepoch('now')),
      ('t-002', 'Retro Y2K Scrapbook', '#c084fc', 'y2k-scrapbook', '["y2k.svg"]', 's-002', '/og/y2k.svg', 1, 2, unixepoch('now')),
      ('t-003', 'Midnight Neon', '#fb7185', 'midnight-neon', '["neon.svg"]', 's-003', '/og/neon.svg', 1, 3, unixepoch('now')),
      ('t-004', 'Cinema Story', '#fb923c', 'cinema-story', '["cinema.svg"]', 's-004', '/og/cinema.svg', 1, 4, unixepoch('now')),
      ('t-reasons-envelope', 'Reasons Envelope', '#f472a6', 'reasons-envelope', '["heart","sparkle"]', 's-001', '/og/reasons-envelope.svg', 1, 0, unixepoch('now'));
    PRAGMA user_version = 1;
  `);
  console.log('Initialized SQLite database');
}

initializeDatabase();

function ensurePublicSlugs() {
  const columns = db.prepare('PRAGMA table_info(wishes)').all();
  if (!columns.some((column) => column.name === 'public_slug')) db.exec('ALTER TABLE wishes ADD COLUMN public_slug TEXT');
  const rows = db.prepare('SELECT id FROM wishes WHERE public_slug IS NULL OR public_slug = \'\'').all();
  const update = db.prepare('UPDATE wishes SET public_slug = ? WHERE id = ?');
  for (const row of rows) update.run(generatePublicSlug(), row.id);
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_wishes_public_slug ON wishes(public_slug)');
}

ensurePublicSlugs();

function createDbAdapter(database) {
  return {
    prepare(sql) {
      let args = [];
      return {
        bind(...values) { args = values; return this; },
        async first() { return database.prepare(sql).get(...args) || null; },
        async all() { return { results: database.prepare(sql).all(...args) }; },
        async run() { database.prepare(sql).run(...args); return { success: true }; },
      };
    },
  };
}

function safePath(root, key) {
  const resolved = path.resolve(root, key);
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) throw new Error('Invalid asset path');
  return resolved;
}

const contentTypes = { '.css': 'text/css; charset=utf-8', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.wav': 'audio/wav', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png' };

function createDiskBucket(root) {
  return {
    async put(key, body, options = {}) {
      const filePath = safePath(root, key);
      await fsp.mkdir(path.dirname(filePath), { recursive: true });
      await fsp.writeFile(filePath, body instanceof ArrayBuffer ? new Uint8Array(body) : new Uint8Array(body));
      if (options.httpMetadata?.contentType) await fsp.writeFile(`${filePath}.meta.json`, JSON.stringify({ contentType: options.httpMetadata.contentType }));
    },
    async get(key) {
      const filePath = safePath(root, key);
      try {
        const body = await fsp.readFile(filePath);
        let contentType = contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream';
        try { contentType = JSON.parse(await fsp.readFile(`${filePath}.meta.json`, 'utf8')).contentType || contentType; } catch { /* optional metadata */ }
        return { body, writeHttpMetadata(headers) { headers.set('Content-Type', contentType); } };
      } catch (error) {
        if (error.code === 'ENOENT' && key.startsWith('wishes/sounds/')) {
          const builtInPath = safePath(path.join(projectRoot, 'public', 'audio'), path.basename(key));
          try {
            const body = await fsp.readFile(builtInPath);
            return { body, writeHttpMetadata(headers) { headers.set('Content-Type', 'audio/wav'); } };
          } catch { return null; }
        }
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async delete(keys) {
      for (const key of (Array.isArray(keys) ? keys : [keys])) {
        const filePath = safePath(root, key);
        await fsp.rm(filePath, { force: true });
        await fsp.rm(`${filePath}.meta.json`, { force: true });
      }
    },
    async list({ prefix = '', limit = 1000 } = {}) {
      const objects = [];
      async function walk(directory) {
        if (objects.length >= limit) return;
        let entries = [];
        try { entries = await fsp.readdir(directory, { withFileTypes: true }); } catch { return; }
        for (const entry of entries) {
          if (objects.length >= limit) return;
          const fullPath = path.join(directory, entry.name);
          if (entry.isDirectory()) await walk(fullPath);
          else if (!entry.name.endsWith('.meta.json')) {
            const key = path.relative(root, fullPath).replaceAll(path.sep, '/');
            if (key.startsWith(prefix)) objects.push({ key, size: (await fsp.stat(fullPath)).size });
          }
        }
      }
      await walk(root);
      return { objects };
    },
  };
}

const bucket = createDiskBucket(storageDir);

async function serveStatic(request) {
  let relative = decodeURIComponent(new URL(request.url).pathname).replace(/^\/+/, '') || 'index.html';
  try {
    const filePath = safePath(path.join(projectRoot, 'dist'), relative);
    return new Response(await fsp.readFile(filePath), { headers: { 'Content-Type': contentTypes[path.extname(filePath).toLowerCase()] || 'application/octet-stream' } });
  } catch { return new Response('Not Found', { status: 404 }); }
}

const env = {
  DB: createDbAdapter(db), PHOTOS_BUCKET: bucket, ASSETS: { fetch: serveStatic },
  APP_NAME: process.env.APP_NAME || 'WishLink',
  PUBLIC_BASE_URL: process.env.PUBLIC_BASE_URL || process.env.RENDER_EXTERNAL_URL || `http://localhost:${port}`,
  COMMUNITY_URL: process.env.COMMUNITY_URL || 'https://discord.gg/wishlink', CONTACT_EMAIL: process.env.CONTACT_EMAIL || 'hello@wishlink.app',
  TURNSTILE_SITE_KEY: process.env.TURNSTILE_SITE_KEY || '1x00000000000000000000AA', TURNSTILE_SECRET_KEY: process.env.TURNSTILE_SECRET_KEY || '',
  ADMIN_SECRET: process.env.ADMIN_SECRET || '',
  M_ADMIN_KEY: process.env.M_ADMIN_KEY || '', S_ADMIN_KEY: process.env.S_ADMIN_KEY || '', EVERYDAY_CODE: process.env.EVERYDAY_CODE || '',
  DISCORD_WEBHOOK: process.env.DISCORD_WEBHOOK || '', IP_HASH_SALT: process.env.IP_HASH_SALT || 'wishlink-local-salt',
  STORAGE_CAP_BYTES: process.env.STORAGE_CAP_BYTES || '8589934592', DAILY_WISH_LIMIT: process.env.DAILY_WISH_LIMIT || '1000',
  MAX_CARDS_PER_DAY: process.env.MAX_CARDS_PER_DAY || '1000', DAILY_REPORT_LIMIT: process.env.DAILY_REPORT_LIMIT || '5',
};

const app = express();
app.set('view engine', 'ejs');
app.set('views', path.join(projectRoot, 'views'));
app.disable('x-powered-by');

// EJS owns the main page. The existing browser assets remain available through Express.
app.get('/', (_request, response) => response.render('home', { appName: env.APP_NAME }));
app.get('/xadminx', (_request, response) => response.render('admin', { appName: env.APP_NAME }));
app.use(express.static(path.join(projectRoot, 'dist'), { extensions: ['html'] }));
// Keep assets available after a fresh clone before dist/ has been generated.
app.use(express.static(path.join(projectRoot, 'public'), { extensions: ['html'] }));
// Keep the existing API/business layer while Express handles HTTP, middleware, and views.
app.use(async (incoming, response, next) => {
  try {
    const headers = new Headers();
    for (const [key, value] of Object.entries(incoming.headers)) headers.set(key, Array.isArray(value) ? value.join(', ') : value || '');
    const init = { method: incoming.method, headers };
    if (incoming.method !== 'GET' && incoming.method !== 'HEAD') { init.body = incoming; init.duplex = 'half'; }
    const result = await worker.fetch(new Request(`http://127.0.0.1:${port}${incoming.url}`, init), env);
    result.headers.forEach((value, key) => response.setHeader(key, value));
    response.status(result.status).send(Buffer.from(await result.arrayBuffer()));
  } catch (error) {
    console.error('Request failed:', error);
    next(error);
  }
});

const server = app.listen(port, host, () => {
  console.log(`WishLink Express + EJS server running at http://${host}:${port}`);
  console.log(`SQLite database: ${databasePath}`);
  console.log(`Local photo storage: ${storageDir}`);
});

function shutdown() { server.close(() => db.close()); }
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
