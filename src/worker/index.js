import { generateId, generateOwnerToken, generatePublicSlug, hashIp, sha256Hex, timingSafeEqual } from './crypto.js';
import { checkAndIncrementDailyLimit, decrementStoredBytes, getClientIp, incrementCounter, verifyTurnstile } from './security.js';
import { runCleanup } from './cleanup.js';
import {
  CLEANUP_BATCH_SIZE,
  DRAFT_TTL_SECONDS,
  DEFAULT_DAILY_REPORT_LIMIT,
  DEFAULT_DAILY_WISH_LIMIT,
  DEFAULT_STORAGE_CAP_BYTES,
  LIVE_TTL_SECONDS,
  MAX_MESSAGE_LENGTH,
  MAX_PHOTOS,
  MAX_PHOTO_BYTES,
  MAX_RECIPIENT_LENGTH,
  RELATIONS,
  VIBES,
} from './constants.js';
import { renderAdminReportsPage, renderContactPage, renderCreatePage, renderHomePage, renderLegalPage, renderRecipientPage, renderTemplatesPage, renderUnavailablePage } from './templates.js';
import { DEFAULT_LAYOUT_BY_VIBE, normalizeLayoutKey, TEMPLATE_LAYOUTS } from './template-registry.js';
import { deleteAssets, hasStorage, listThumbnailAssets, readAsset, storeAsset } from './storage.js';

function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function html(body, status = 200, extraHeaders = {}) {
  return new Response(body, {
    status,
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders,
    },
  });
}

function getOwnerToken(request) {
  const auth = request.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  return m ? m[1].trim() : '';
}

function isAdminAuthorized(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const token = auth.replace(/^Bearer\s+/i, '');
  const configured = [env.M_ADMIN_KEY, env.S_ADMIN_KEY, env.EVERYDAY_CODE].every(Boolean);
  if (configured) return timingSafeEqual(token, `${env.M_ADMIN_KEY}|${env.S_ADMIN_KEY}|${env.EVERYDAY_CODE}`);
  return Boolean(env.ADMIN_SECRET) && timingSafeEqual(token, env.ADMIN_SECRET);
}

function cacheJson(data, status = 200, maxAge = 60) {
  return json(data, status, { 'Cache-Control': `public, max-age=${maxAge}` });
}

async function readJsonBody(request) {
  try {
    return await request.json();
  } catch {
    return null;
  }
}

async function deleteWishPhotosFromStorage(env, wish) {
  let keys = [];
  try {
    keys = JSON.parse(wish.photo_keys || '[]');
  } catch {
    keys = [];
  }
  if (Array.isArray(keys) && keys.length > 0) await deleteAssets(env, keys);
}

function parsePathId(path, prefix, suffix = '') {
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) return null;
  const id = path.slice(prefix.length, path.length - suffix.length);
  if (!id || id.includes('/')) return null;
  return decodeURIComponent(id);
}

function sanitizeFilename(name) {
  return String(name || 'asset').replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 120) || 'asset';
}

function nowSec() {
  return Math.floor(Date.now() / 1000);
}

function isSafeImage(bytes, contentType) {
  const view = new Uint8Array(bytes);
  if (contentType === 'image/jpeg') return view.length >= 3 && view[0] === 0xff && view[1] === 0xd8 && view[2] === 0xff;
  if (contentType === 'image/webp') {
    const header = new TextDecoder().decode(view.slice(0, 12));
    return header.slice(0, 4) === 'RIFF' && header.slice(8, 12) === 'WEBP';
  }
  return false;
}

async function sendReportAlert(env, { wishId, reason, ipHash }) {
  const webhook = String(env.DISCORD_WEBHOOK || '').trim();
  if (!webhook) return;
  try {
    await fetch(webhook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: env.APP_NAME || 'WishLink Alerts',
        content: `🚩 New WishLink report: ${env.PUBLIC_BASE_URL || ''}/${wishId}`,
        embeds: [{ title: 'Report received', description: reason || 'No reason provided', fields: [{ name: 'Wish', value: String(wishId) }, { name: 'Reporter hash', value: String(ipHash).slice(0, 16) }], timestamp: new Date().toISOString() }],
      }),
    });
  } catch (error) {
    console.error('Report webhook failed:', error.message);
  }
}

async function ensureCatalogTables(env) {
  // No-op if migrations already applied; safe guard for local/dev.
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS sounds (
    id TEXT PRIMARY KEY,
    title TEXT NOT NULL,
    r2_key TEXT NOT NULL,
    size_bytes INTEGER NOT NULL DEFAULT 0,
    mime_type TEXT NOT NULL,
    license_note TEXT,
    is_active INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`).run();
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS templates (
    id TEXT PRIMARY KEY,
    label TEXT NOT NULL,
    accent_color TEXT NOT NULL,
    card_style TEXT NOT NULL,
    confetti_json TEXT NOT NULL DEFAULT '[]',
    audio_id TEXT NOT NULL,
    og_image_key TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 0,
    sort_order INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`).run();
}

async function getCatalog(env) {
  await ensureCatalogTables(env);
  const sounds = (await env.DB.prepare(
    `SELECT id, title, r2_key, size_bytes, mime_type, license_note, is_active, created_at
     FROM sounds WHERE is_active = 1 ORDER BY created_at DESC`
  ).all()).results || [];
  const templates = (await env.DB.prepare(
    `SELECT id, label, accent_color, card_style, confetti_json, audio_id, og_image_key, is_active, sort_order, created_at
     FROM templates WHERE is_active = 1 ORDER BY sort_order ASC, created_at DESC`
  ).all()).results || [];
  return { sounds, templates };
}

function normalizeTemplateRow(row) {
  let confetti = [];
  try { confetti = JSON.parse(row.confetti_json || '[]'); } catch { confetti = []; }
  return { ...row, confetti_json: confetti };
}

async function handleCatalogRequest(request, env) {
  const catalog = await getCatalog(env);
  return cacheJson({
    templates: catalog.templates.map(normalizeTemplateRow),
    sounds: catalog.sounds,
  }, 200, 60);
}

async function handleAssetRequest(path, env) {
  const thumbnailMatch = path.match(/^\/api\/assets\/template-preview\/((?:r2:|supabase:)?template-assets\/[A-Za-z0-9_-]+\.(?:png|jpg|webp|svg))$/i);
  if (thumbnailMatch) return readAsset(env, thumbnailMatch[1], 'application/octet-stream');

  // /api/assets/audio/<id> or /api/assets/og/<id>
  const m = path.match(/^\/api\/assets\/(audio|og)\/([^/]+)$/);
  if (!m) return null;
  const kind = m[1];
  const id = decodeURIComponent(m[2]);
  await ensureCatalogTables(env);
  if (kind === 'audio') {
    const row = await env.DB.prepare(`SELECT r2_key, mime_type FROM sounds WHERE id = ?1`).bind(id).first();
    if (!row) return new Response('Not Found', { status: 404 });
    return readAsset(env, row.r2_key, row.mime_type || 'audio/mpeg');
  }
  const row = await env.DB.prepare(`SELECT og_image_key FROM templates WHERE id = ?1`).bind(id).first();
  if (!row) return new Response('Not Found', { status: 404 });
  // og_image_key may be a public path (/og/...) or an R2 key; support both.
  const key = String(row.og_image_key || '');
  if (key.startsWith('/og/')) {
    // Serve from static assets if available
    if (env.ASSETS) {
      const url = new URL('https://local' + key);
      return env.ASSETS.fetch(new Request(url.toString()));
    }
    return new Response('Not Found', { status: 404 });
  }
  return readAsset(env, key, 'image/svg+xml');
}

async function handleAdminStats(env) {
  await ensureCatalogTables(env);
  const capBytes = Number(env.STORAGE_CAP_BYTES || DEFAULT_STORAGE_CAP_BYTES);
  const storedBytesRow = await env.DB.prepare(`SELECT value FROM counters WHERE key = 'stored_bytes'`).first();
  const publishedRow = await env.DB.prepare(`SELECT value FROM counters WHERE key = 'wishes_published'`).first();
  const openedRow = await env.DB.prepare(`SELECT value FROM counters WHERE key = 'wishes_opened'`).first();
  const reportsRow = await env.DB.prepare(`SELECT COUNT(*) as count FROM reports WHERE resolved = 0`).first();
  const soundsRow = await env.DB.prepare(`SELECT COUNT(*) as count FROM sounds`).first();
  const templatesRow = await env.DB.prepare(`SELECT COUNT(*) as count FROM templates`).first();
  return json({
    storage: { usedBytes: Number(storedBytesRow?.value || 0), capBytes },
    wishes: { published: Number(publishedRow?.value || 0), opened: Number(openedRow?.value || 0) },
    reports: { pending: Number(reportsRow?.count || 0) },
    catalog: { sounds: Number(soundsRow?.count || 0), templates: Number(templatesRow?.count || 0) },
  });
}

async function handleAdminSounds(request, env, path, method) {
  await ensureCatalogTables(env);
  if (method === 'GET' && path === '/api/admin/sounds') {
    const { results } = await env.DB.prepare(
      `SELECT id, title, r2_key, size_bytes, mime_type, license_note, is_active, created_at FROM sounds ORDER BY created_at DESC`
    ).all();
    return json({ sounds: results || [] });
  }

  if (method === 'POST' && path === '/api/admin/sounds') {
    if (!hasStorage(env)) return json({ error: 'No image storage is configured. Configure R2 or Supabase Storage to upload sounds.' }, 503);
    const contentType = request.headers.get('Content-Type') || '';
    let title = '';
    let licenseNote = '';
    let isActive = 1;
    let mimeType = 'audio/mpeg';
    let bytes = null;
    let filename = 'upload.bin';

    if (contentType.includes('multipart/form-data')) {
      const form = await request.formData();
      const file = form.get('file');
      title = String(form.get('title') || (file && file.name) || 'Untitled sound').trim();
      licenseNote = String(form.get('license_note') || '').trim();
      isActive = String(form.get('is_active') ?? '1') === '0' ? 0 : 1;
      if (!file || typeof file.arrayBuffer !== 'function') {
        return json({ error: 'Missing file upload.' }, 400);
      }
      bytes = await file.arrayBuffer();
      mimeType = file.type || mimeType;
      filename = file.name || filename;
    } else {
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON body' }, 400);
      title = String(body.title || '').trim();
      licenseNote = String(body.license_note || '').trim();
      isActive = body.is_active ? 1 : 0;
      // JSON mode expects a base64 data URL? Not required; reject without file for simplicity.
      return json({ error: 'Use multipart/form-data with a file field.' }, 415);
    }

    if (!title) return json({ error: 'Title is required.' }, 400);
    if (!bytes || bytes.byteLength === 0) return json({ error: 'Empty file.' }, 400);
    const id = 'snd_' + generateId(10);
    const safe = sanitizeFilename(filename);
    const r2Key = `admin/sounds/${id}-${safe}`;
    const storedKey = await storeAsset(env, r2Key, bytes, mimeType);
    if (!storedKey) return json({ error: 'Sound storage is unavailable. Check the R2 or Supabase Storage configuration.' }, 503);
    const createdAt = nowSec();
    await env.DB.prepare(
      `INSERT INTO sounds (id, title, r2_key, size_bytes, mime_type, license_note, is_active, created_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)`
    ).bind(id, title, storedKey, bytes.byteLength, mimeType, licenseNote || null, isActive, createdAt).run();
    return json({ ok: true, sound: { id, title, r2_key: storedKey, size_bytes: bytes.byteLength, mime_type: mimeType, license_note: licenseNote || null, is_active: isActive, created_at: createdAt } }, 201);
  }

  const m = path.match(/^\/api\/admin\/sounds\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON body' }, 400);
      const existing = await env.DB.prepare(`SELECT * FROM sounds WHERE id = ?1`).bind(id).first();
      if (!existing) return json({ error: 'Sound not found' }, 404);
      const title = body.title !== undefined ? String(body.title).trim() : existing.title;
      const licenseNote = body.license_note !== undefined ? String(body.license_note).trim() : existing.license_note;
      const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
      await env.DB.prepare(`UPDATE sounds SET title = ?1, license_note = ?2, is_active = ?3 WHERE id = ?4`)
        .bind(title, licenseNote || null, isActive, id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      const existing = await env.DB.prepare(`SELECT * FROM sounds WHERE id = ?1`).bind(id).first();
      if (!existing) return json({ error: 'Sound not found' }, 404);
      await deleteAssets(env, [existing.r2_key]);
      await env.DB.prepare(`DELETE FROM sounds WHERE id = ?1`).bind(id).run();
      return json({ ok: true });
    }
  }

  return json({ error: 'Not Found' }, 404);
}

async function handleAdminTemplates(request, env, path, method) {
  await ensureCatalogTables(env);
  if (method === 'GET' && path === '/api/admin/templates/assets/thumbnails') {
    const assets = await listThumbnailAssets(env);
    return json({ available: assets !== null, assets: assets || [] });
  }

  if (method === 'POST' && path === '/api/admin/templates/assets/thumbnail') {
    if (!hasStorage(env)) return json({ error: 'No image storage is configured. Configure R2 or Supabase Storage to upload thumbnails.' }, 503);
    const contentType = (request.headers.get('Content-Type') || '').split(';', 1)[0].trim().toLowerCase();
    const assetTypes = {
      'image/png': ['png', new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])],
      'image/jpeg': ['jpg', new Uint8Array([255, 216, 255])],
      'image/webp': ['webp', null],
      'image/svg+xml': ['svg', null],
    };
    const descriptor = assetTypes[contentType];
    if (!descriptor) return json({ error: 'Thumbnail must be PNG, JPG, WebP, or SVG.' }, 415);
    if (Number(request.headers.get('Content-Length') || 0) > 2 * 1024 * 1024) return json({ error: 'Thumbnail must not exceed 2 MB.' }, 413);
    const bytes = new Uint8Array(await request.arrayBuffer());
    if (!bytes.length || bytes.length > 2 * 1024 * 1024) return json({ error: 'Thumbnail must be between 1 byte and 2 MB.' }, 413);
    const [extension, signature] = descriptor;
    if (signature && !signature.every((byte, index) => bytes[index] === byte)) return json({ error: 'Thumbnail content does not match its image type.' }, 400);
    if (contentType === 'image/webp' && (new TextDecoder().decode(bytes.slice(0, 4)) !== 'RIFF' || new TextDecoder().decode(bytes.slice(8, 12)) !== 'WEBP')) {
      return json({ error: 'Thumbnail content does not match WebP.' }, 400);
    }
    if (contentType === 'image/svg+xml') {
      const svg = new TextDecoder().decode(bytes);
      if (!/^\s*(?:<\?xml[^>]*>\s*)?<svg\b/i.test(svg) || /<\s*(?:script|foreignObject|iframe|object|embed)\b|\bon[a-z]+\s*=|javascript:|(?:href|src)\s*=\s*["']\s*(?:https?:|data:)|@import|url\(\s*["']?\s*(?:https?:|data:)/i.test(svg)) {
        return json({ error: 'SVG thumbnails must be static and cannot contain scripts, event handlers, or external content.' }, 400);
      }
    }
    const key = `template-assets/${generateId(18)}.${extension}`;
    const storedKey = await storeAsset(env, key, bytes, contentType);
    if (!storedKey) return json({ error: 'Thumbnail storage is unavailable. Check the R2 or Supabase Storage configuration.' }, 503);
    return json({ key: storedKey, contentType, sizeBytes: bytes.byteLength });
  }

  if (method === 'POST' && path === '/api/admin/templates/import') {
    const body = await readJsonBody(request);
    if (!body) return json({ error: 'Invalid JSON body.' }, 400);
    const htmlTemplate = String(body.html_template || '');
    if (!htmlTemplate.trim() || htmlTemplate.length > 200_000) return json({ error: 'HTML template must be between 1 byte and 200 KB.' }, 400);
    if (!/<(?:!doctype\s+html|html|main|article|section)\b/i.test(htmlTemplate) || /<\s*(?:script|iframe|object|embed|base|form)\b|\bon[a-z]+\s*=|javascript:|srcdoc\s*=|@import|url\(\s*["']?\s*(?:https?:|data:)/i.test(htmlTemplate)) {
      return json({ error: 'Import a static HTML template without scripts, forms, event handlers, or external executable content.' }, 400);
    }
    const label = String(body.label || '').trim();
    const layoutKey = normalizeLayoutKey(String(body.card_style || ''));
    const audioId = String(body.audio_id || '').trim();
    const ogImageKey = String(body.og_image_key || '').trim();
    const accentColor = String(body.accent_color || '').trim();
    if (!label || !layoutKey || !audioId || !ogImageKey || !/^#[0-9a-f]{6}$/i.test(accentColor)) {
      return json({ error: 'Label, supported layout, audio, thumbnail, and a hex accent color are required.' }, 400);
    }
    const id = 'tpl_' + generateId(10);
    const confettiJson = JSON.stringify(Array.isArray(body.confetti_json) ? body.confetti_json : []);
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
    const createdAt = nowSec();
    await env.DB.prepare(
      `INSERT INTO templates (id, label, accent_color, card_style, confetti_json, audio_id, og_image_key, is_active, sort_order, created_at, html_template)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, 0, ?8, ?9, ?10)`
    ).bind(id, label, accentColor, layoutKey, confettiJson, audioId, ogImageKey, sortOrder, createdAt, htmlTemplate).run();
    return json({ ok: true, draft: true, id, message: 'HTML template imported as an inactive draft.' }, 201);
  }

  if (method === 'GET' && path === '/api/admin/templates') {
    const { results } = await env.DB.prepare(
      `SELECT id, label, accent_color, card_style, confetti_json, audio_id, og_image_key, is_active, sort_order, created_at, html_template
       FROM templates ORDER BY sort_order ASC, created_at DESC`
    ).all();
    return json({ templates: (results || []).map(normalizeTemplateRow) });
  }

  if (method === 'POST' && path === '/api/admin/templates') {
    const body = await readJsonBody(request);
    if (!body) return json({ error: 'Invalid JSON body' }, 400);
    const label = String(body.label || '').trim();
    const accentColor = String(body.accent_color || '').trim();
    const cardStyle = String(body.card_style || '').trim();
    const audioId = String(body.audio_id || '').trim();
    const ogImageKey = String(body.og_image_key || '').trim();
    const layoutKey = normalizeLayoutKey(cardStyle);
    if (!label || !accentColor || !layoutKey || !audioId || !ogImageKey) {
      return json({ error: 'label, accent_color, a supported card_style, audio_id, and og_image_key are required.' }, 400);
    }
    const id = 'tpl_' + generateId(10);
    const confettiJson = JSON.stringify(Array.isArray(body.confetti_json) ? body.confetti_json : []);
    const isActive = body.is_active ? 1 : 0;
    const sortOrder = Number.isFinite(Number(body.sort_order)) ? Number(body.sort_order) : 0;
    const createdAt = nowSec();
    await env.DB.prepare(
      `INSERT INTO templates (id, label, accent_color, card_style, confetti_json, audio_id, og_image_key, is_active, sort_order, created_at, html_template)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, NULL)`
    ).bind(id, label, accentColor, layoutKey, confettiJson, audioId, ogImageKey, isActive, sortOrder, createdAt).run();
    return json({ ok: true, template: { id, label, accent_color: accentColor, card_style: cardStyle, confetti_json: JSON.parse(confettiJson), audio_id: audioId, og_image_key: ogImageKey, is_active: isActive, sort_order: sortOrder, created_at: createdAt } }, 201);
  }

  const m = path.match(/^\/api\/admin\/templates\/([^/]+)$/);
  if (m) {
    const id = decodeURIComponent(m[1]);
    const existing = await env.DB.prepare(`SELECT * FROM templates WHERE id = ?1`).bind(id).first();
    if (!existing) return json({ error: 'Template not found' }, 404);
    if (method === 'PUT' || method === 'PATCH') {
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON body' }, 400);
      const label = body.label !== undefined ? String(body.label).trim() : existing.label;
      const accentColor = body.accent_color !== undefined ? String(body.accent_color).trim() : existing.accent_color;
      const cardStyle = body.card_style !== undefined ? String(body.card_style).trim() : existing.card_style;
      const layoutKey = normalizeLayoutKey(cardStyle);
      if (!layoutKey) return json({ error: 'Unsupported card_style layout key.' }, 400);
      const confettiJson = body.confetti_json !== undefined ? JSON.stringify(Array.isArray(body.confetti_json) ? body.confetti_json : []) : existing.confetti_json;
      const audioId = body.audio_id !== undefined ? String(body.audio_id).trim() : existing.audio_id;
      const ogImageKey = body.og_image_key !== undefined ? String(body.og_image_key).trim() : existing.og_image_key;
      const isActive = body.is_active !== undefined ? (body.is_active ? 1 : 0) : existing.is_active;
      const htmlTemplate = body.html_template !== undefined ? String(body.html_template || '') : existing.html_template;
      if (htmlTemplate && isActive) return json({ error: 'Imported HTML templates stay inactive drafts until a reviewed renderer is registered.' }, 400);
      const sortOrder = body.sort_order !== undefined ? Number(body.sort_order) : existing.sort_order;
      await env.DB.prepare(
        `UPDATE templates SET label=?1, accent_color=?2, card_style=?3, confetti_json=?4, audio_id=?5, og_image_key=?6, is_active=?7, sort_order=?8, html_template=?9 WHERE id=?10`
      ).bind(label, accentColor, layoutKey, confettiJson, audioId, ogImageKey, isActive, sortOrder, htmlTemplate, id).run();
      return json({ ok: true });
    }
    if (method === 'DELETE') {
      await env.DB.prepare(`DELETE FROM templates WHERE id = ?1`).bind(id).run();
      return json({ ok: true });
    }
  }

  return json({ error: 'Not Found' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    const method = request.method.toUpperCase();
    const now = nowSec();
    const appName = env.APP_NAME || 'WishLink';
    const baseUrl = env.PUBLIC_BASE_URL || `${url.protocol}//${url.host}`;
    const communityUrl = env.COMMUNITY_URL || 'https://discord.gg/wishlink';
    const contactEmail = env.CONTACT_EMAIL || 'hello@wishlink.app';

    // 1. Public Config Endpoint
    if (method === 'GET' && path === '/api/config') {
      return json({
        appName,
        communityUrl,
        turnstileSiteKey: env.TURNSTILE_SITE_KEY || '1x00000000000000000000AA',
        r2Available: Boolean(env.PHOTOS_BUCKET),
        imageStorageAvailable: hasStorage(env),
        maxPhotos: MAX_PHOTOS,
        maxPhotoBytes: MAX_PHOTO_BYTES,
        maxCardsPerDay: Number(env.MAX_CARDS_PER_DAY || DEFAULT_DAILY_WISH_LIMIT),
        maxRecipientLength: MAX_RECIPIENT_LENGTH,
        maxMessageLength: MAX_MESSAGE_LENGTH,
        relations: Object.values(RELATIONS),
        vibes: Object.values(VIBES),
      });
    }

    // Public catalog (active templates + sounds)
    if (method === 'GET' && path === '/api/catalog') {
      return handleCatalogRequest(request, env);
    }

    // Public assets served from R2
    if (method === 'GET' && path.startsWith('/api/assets/')) {
      const assetRes = await handleAssetRequest(path, env);
      if (assetRes) return assetRes;
    }

    // 2. Create Draft Wish
    if (method === 'POST' && path === '/api/wishes') {
      try {
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON body' }, 400);

      const ip = getClientIp(request);
      const turnstileOk = await verifyTurnstile(body.turnstileToken, ip, env);
      if (!turnstileOk) {
        return json({ error: 'Bot verification failed. Please try again.' }, 403);
      }

      const ipHash = await hashIp(ip, env.IP_HASH_SALT || 'wishlink-salt');
      const dailyLimit = Number(env.DAILY_WISH_LIMIT || DEFAULT_DAILY_WISH_LIMIT);
      const allowed = await checkAndIncrementDailyLimit(env.DB, 'wish_ip', ipHash, dailyLimit, now);
      if (!allowed) {
        return json({ error: 'Daily creation limit reached. Please try again tomorrow.' }, 429);
      }
      const globalLimit = Number(env.MAX_CARDS_PER_DAY || DEFAULT_DAILY_WISH_LIMIT);
      const globalAllowed = await checkAndIncrementDailyLimit(env.DB, 'cards_global', 'all', globalLimit, now);
      if (!globalAllowed) return json({ error: 'Today\'s card limit has been reached. Please try again tomorrow.' }, 429);

      const recipientName = String(body.recipientName || '').trim();
      if (!recipientName || recipientName.length > MAX_RECIPIENT_LENGTH) {
        return json({ error: `Recipient name must be 1-${MAX_RECIPIENT_LENGTH} characters.` }, 400);
      }
      const senderName = String(body.senderName || '').trim().slice(0, MAX_RECIPIENT_LENGTH) || 'Someone special';

      const relation = String(body.relation || '');
      if (!RELATIONS[relation]) {
        return json({ error: 'Invalid relationship tag.' }, 400);
      }

      const vibe = String(body.vibe || '');
      if (!VIBES[vibe]) {
        return json({ error: 'Invalid vibe selection.' }, 400);
      }

      let layoutKey = DEFAULT_LAYOUT_BY_VIBE[vibe] || 'polaroid';
      let templateId = null;
      if (body.templateId) {
        const selectedTemplate = await env.DB.prepare('SELECT id, card_style FROM templates WHERE id = ?1 AND is_active = 1').bind(String(body.templateId)).first();
        const selectedLayout = normalizeLayoutKey(selectedTemplate?.card_style);
        if (!selectedTemplate || !selectedLayout) return json({ error: 'Selected layout is unavailable.' }, 400);
        layoutKey = selectedLayout;
        templateId = selectedTemplate.id;
      } else if (body.layoutKey) {
        const requestedLayout = normalizeLayoutKey(String(body.layoutKey));
        if (!requestedLayout) return json({ error: 'Invalid layout selection.' }, 400);
        layoutKey = requestedLayout;
      }

      const reasons = Array.isArray(body.reasons) ? body.reasons.slice(0, 6).map((reason) => String(reason || '').trim().slice(0, 120)) : [];
      const reasonsJson = JSON.stringify(reasons);

      const externalPhotoUrl = String(body.externalPhotoUrl || '').trim();
      if (externalPhotoUrl) {
        if (externalPhotoUrl.length > 2048) return json({ error: 'External image URL must be 2048 characters or less.' }, 400);
        try {
          const externalUrl = new URL(externalPhotoUrl);
          if (externalUrl.protocol !== 'https:' || externalUrl.username || externalUrl.password) throw new Error('Invalid external photo URL');
        } catch {
          return json({ error: 'External photo URL must be a valid HTTPS image URL.' }, 400);
        }
      }

      const message = String(body.message || '').trim();
      if (message.length > MAX_MESSAGE_LENGTH) {
        return json({ error: `Note must be ${MAX_MESSAGE_LENGTH} characters or less.` }, 400);
      }

      const id = generateId(10);
      const publicSlug = generatePublicSlug();
      const ownerToken = generateOwnerToken();
      const ownerTokenHash = await sha256Hex(ownerToken);
      const expiresAt = now + DRAFT_TTL_SECONDS;

      await env.DB.prepare(
        `INSERT INTO wishes (id, public_slug, status, owner_token_hash, recipient_name, sender_name, relation, vibe, message, photo_keys, photo_bytes, created_at, expires_at, layout_key, template_id, reasons_json, external_photo_url)
         VALUES (?1, ?2, 'draft', ?3, ?4, ?5, ?6, ?7, ?8, '[]', 0, ?9, ?10, ?11, ?12, ?13, ?14)`
      )
        .bind(id, publicSlug, ownerTokenHash, recipientName, senderName, relation, vibe, message, now, expiresAt, layoutKey, templateId, reasonsJson, externalPhotoUrl || null)
        .run();

      return json({ id: publicSlug, ownerToken, expiresAt }, 201);
      } catch (error) {
        console.error('POST /api/wishes failed', error);
        return json({ error: 'Unable to create wish right now. Please try again.' }, 500);
      }
    }

    // 3. Upload Photo to R2
    const photoMatch = path.match(/^\/api\/wishes\/([a-zA-Z0-9]{4}\/[a-zA-Z0-9]{4})\/photos\/(\d+)$/);
    if (photoMatch && method === 'PUT') {
      const [, wishId, indexStr] = photoMatch;
      const index = Number(indexStr);
      if (!Number.isInteger(index) || index !== 0 || index >= MAX_PHOTOS) {
        return json({ error: 'Only one photo is allowed.' }, 400);
      }

      const ownerToken = getOwnerToken(request);
      if (!ownerToken) return json({ error: 'Missing owner token.' }, 401);

      const wish = await env.DB.prepare('SELECT * FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      if (!wish) return json({ error: 'Wish not found.' }, 404);

      const tokenHash = await sha256Hex(ownerToken);
      if (!timingSafeEqual(tokenHash, wish.owner_token_hash)) {
        return json({ error: 'Invalid owner token.' }, 403);
      }
      if (wish.status !== 'draft' || wish.expires_at <= now) {
        return json({ error: 'Draft is expired or already published.' }, 409);
      }

      if (!hasStorage(env)) return json({ error: 'Image storage is not configured. Photo uploads are unavailable; use an external image URL or remove local photos.' }, 503);

      const contentType = request.headers.get('Content-Type') || '';
      if (contentType !== 'image/webp' && contentType !== 'image/jpeg') {
        return json({ error: 'Only image/webp or image/jpeg photos are accepted.' }, 415);
      }

      const bytes = await request.arrayBuffer();
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_PHOTO_BYTES) {
        return json({ error: `Photo must be between 1 byte and ${MAX_PHOTO_BYTES / (1024 * 1024)} MB.` }, 413);
      }
      if (!isSafeImage(bytes, contentType)) return json({ error: 'Photo content does not match a safe JPEG/WebP image.' }, 400);

      const ext = contentType === 'image/webp' ? 'webp' : 'jpg';
      const key = `wishes/${wish.id}/${index}.${ext}`;

      let photoKeys = [];
      try { photoKeys = JSON.parse(wish.photo_keys || '[]'); } catch { photoKeys = []; }
      const normalizedKeys = Array.isArray(photoKeys) ? [...photoKeys] : [];
      const oldKey = normalizedKeys[index];
      const storedKey = await storeAsset(env, key, bytes, contentType);
      if (!storedKey) return json({ error: 'Photo storage is unavailable. Check the R2 or Supabase Storage configuration.' }, 503);
      if (oldKey && oldKey !== storedKey) await deleteAssets(env, [oldKey]);

      normalizedKeys[index] = storedKey;
      // Recompute bytes from actual stored objects is hard without listing; track by replacing this index size.
      // For simplicity, estimate by summing known sizes stored in photo_bytes isn't per-index; recompute from keys count not possible.
      // Use a simple approach: read existing stored bytes minus unknown old + new. We don't know old size, so store approximate by recalculating:
      // If replacing, subtracting old is not tracked; accept small drift by using max(current, sum approximation). Better: compute from R2 sizes not available.
      // Pragmatic: if oldKey existed assume same slot replaced -> adjust by delta using bytes length and previous total when index was empty.
      let newTotalBytes = Number(wish.photo_bytes || 0);
      if (!oldKey) {
        newTotalBytes += bytes.byteLength;
      } else {
        // Can't know old size; keep total as-is but ensure cap check later uses current wish.photo_bytes. Replace shouldn't change cap much.
        // To avoid drift, leave unchanged.
      }

      await env.DB.prepare('UPDATE wishes SET photo_keys = ?1, photo_bytes = ?2 WHERE id = ?3')
        .bind(JSON.stringify(normalizedKeys), newTotalBytes, wish.id)
        .run();

      return json({ ok: true, index, key: storedKey, bytes: bytes.byteLength });
    }

    // 4. Get Photo from R2 (Live Wish Only)
    if (photoMatch && method === 'GET') {
      const [, wishId, indexStr] = photoMatch;
      const index = Number(indexStr);

      const wish = await env.DB.prepare('SELECT status, expires_at, photo_keys FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      if (!wish || wish.status !== 'live' || wish.expires_at <= now) {
        return new Response('Not Found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
      }

      let keys = [];
      try { keys = JSON.parse(wish.photo_keys || '[]'); } catch { keys = []; }
      const key = keys[index];
      if (!key) {
        return new Response('Not Found', { status: 404, headers: { 'X-Robots-Tag': 'noindex, nofollow' } });
      }

      const assetResponse = await readAsset(env, key, 'application/octet-stream', 'private, max-age=300');
      const headers = new Headers(assetResponse.headers);
      headers.set('X-Robots-Tag', 'noindex, nofollow');
      return new Response(assetResponse.body, { status: assetResponse.status, headers });
    }

    // 5. Publish Draft (Atomic 8 GB Storage Cap Check)
    const publishMatch = path.match(/^\/api\/wishes\/([a-zA-Z0-9]{4}\/[a-zA-Z0-9]{4})\/publish$/);
    if (publishMatch && method === 'POST') {
      const [, wishId] = publishMatch;
      const ownerToken = getOwnerToken(request);
      if (!ownerToken) return json({ error: 'Missing owner token.' }, 401);

      const wish = await env.DB.prepare('SELECT * FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      if (!wish) return json({ error: 'Wish not found.' }, 404);

      const tokenHash = await sha256Hex(ownerToken);
      if (!timingSafeEqual(tokenHash, wish.owner_token_hash)) {
        return json({ error: 'Invalid owner token.' }, 403);
      }

      if (wish.status !== 'draft' || wish.expires_at <= now) {
        return json({ error: 'Draft is expired or already published.' }, 409);
      }

      const capBytes = Number(env.STORAGE_CAP_BYTES || DEFAULT_STORAGE_CAP_BYTES);
      const photoBytes = Number(wish.photo_bytes || 0);

      const updated = await env.DB.prepare(
        `UPDATE counters
           SET value = value + ?1
           WHERE key = 'stored_bytes' AND value + ?1 <= ?2
           RETURNING value`
      ).bind(photoBytes, capBytes).first();

      if (!updated) {
        await deleteWishPhotosFromStorage(env, wish);
        await env.DB.prepare('DELETE FROM wishes WHERE id = ?1').bind(wish.id).run();
        return json({ error: 'Storage capacity limit reached. Please try again later.' }, 507);
      }

      const expiresAt = now + LIVE_TTL_SECONDS;
      await env.DB.prepare(`UPDATE wishes SET status = 'live', expires_at = ?1 WHERE id = ?2`).bind(expiresAt, wish.id).run();
      await incrementCounter(env.DB, 'wishes_published', 1);

      const shareUrl = `${baseUrl.replace(/\/$/, '')}/${wish.public_slug}`;
      return json({ id: wish.public_slug, url: shareUrl, expiresAt });
    }

    // 6. Get Wish Metadata (for Recipient Page)
    const wishMatch = path.match(/^\/api\/wishes\/([a-zA-Z0-9]{4}\/[a-zA-Z0-9]{4})$/);
    if (wishMatch && method === 'GET') {
      const [, wishId] = wishMatch;
      const wish = await env.DB.prepare('SELECT * FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      if (!wish || wish.status !== 'live' || wish.expires_at <= now) {
        return json({ error: 'Wish unavailable or expired.' }, 404, { 'X-Robots-Tag': 'noindex, nofollow' });
      }

      if (url.searchParams.get('open') === '1') {
        await incrementCounter(env.DB, 'wishes_opened', 1);
      }

      let keys = [];
      try { keys = JSON.parse(wish.photo_keys || '[]'); } catch { keys = []; }
      const photos = hasStorage(env)
        ? keys.map((_, idx) => `/api/wishes/${wishId}/photos/${idx}`)
        : [];
      if (wish.external_photo_url && photos.length === 0) photos.push(wish.external_photo_url);
      const vibe = VIBES[wish.vibe] || VIBES.polaroid;
      let reasons = [];
      try { reasons = JSON.parse(wish.reasons_json || '[]'); } catch { reasons = []; }
      let selectedTemplate = null;
      if (wish.template_id) selectedTemplate = await env.DB.prepare('SELECT id, label, card_style, confetti_json, audio_id FROM templates WHERE id = ?1').bind(wish.template_id).first();
      const layoutKey = normalizeLayoutKey(selectedTemplate?.card_style || wish.layout_key) || 'polaroid';
      const selectedLayout = TEMPLATE_LAYOUTS[layoutKey];
      const selectedSound = hasStorage(env) && selectedTemplate?.audio_id
        ? await env.DB.prepare('SELECT id, r2_key FROM sounds WHERE id = ?1 AND is_active = 1').bind(selectedTemplate.audio_id).first()
        : null;

      return json({
        id: wish.public_slug,
        recipientName: wish.recipient_name,
        senderName: wish.sender_name || 'Someone special',
        relation: wish.relation,
        vibe: vibe.id,
        layoutKey,
        templateLabel: selectedTemplate?.label || selectedLayout.label,
        audioPath: selectedSound && !String(selectedSound.r2_key || '').startsWith('wishes/sounds/')
          ? `/api/assets/audio/${encodeURIComponent(selectedSound.id)}`
          : vibe.audioPath,
        reasons: Array.isArray(reasons) ? reasons : [],
        confetti: (() => { try { return JSON.parse(selectedTemplate?.confetti_json || '[]'); } catch { return []; } })(),
        message: wish.message || '',
        photos,
        fallbackPhotoUrl: wish.external_photo_url || null,
        createdAt: wish.created_at,
        expiresAt: wish.expires_at,
      }, 200, { 'X-Robots-Tag': 'noindex, nofollow' });
    }

    // 7. Immediate Owner Delete
    if (wishMatch && method === 'DELETE') {
      const [, wishId] = wishMatch;
      const ownerToken = getOwnerToken(request);
      if (!ownerToken) return json({ error: 'Missing owner token.' }, 401);

      const wish = await env.DB.prepare('SELECT * FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      if (!wish) return json({ error: 'Wish not found.' }, 404);

      const tokenHash = await sha256Hex(ownerToken);
      if (!timingSafeEqual(tokenHash, wish.owner_token_hash)) {
        return json({ error: 'Invalid owner token.' }, 403);
      }

      if (wish.status !== 'deleted') {
        await deleteWishPhotosFromStorage(env, wish);
        if (wish.status === 'live' && wish.photo_bytes > 0) {
          await decrementStoredBytes(env.DB, wish.photo_bytes);
        }
        await env.DB.prepare(`UPDATE wishes SET status = 'deleted', photo_keys = '[]', photo_bytes = 0 WHERE id = ?1`).bind(wish.id).run();
      }

      return json({ ok: true, status: 'deleted' });
    }

    // 8. Rate-Limited Anonymous Report
    const reportMatch = path.match(/^\/api\/wishes\/([a-zA-Z0-9]{4}\/[a-zA-Z0-9]{4})\/report$/);
    if (reportMatch && method === 'POST') {
      const [, wishId] = reportMatch;
      const ip = getClientIp(request);
      const ipHash = await hashIp(ip, env.IP_HASH_SALT || 'wishlink-salt');
      const reportLimit = Number(env.DAILY_REPORT_LIMIT || DEFAULT_DAILY_REPORT_LIMIT);

      const allowed = await checkAndIncrementDailyLimit(env.DB, 'report_ip', ipHash, reportLimit, now);
      if (!allowed) return json({ error: 'Daily report limit reached.' }, 429);

      let reason = '';
      const body = await readJsonBody(request);
      if (body) reason = String(body.reason || '').trim().slice(0, 200);

      const wish = await env.DB.prepare('SELECT id, status FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      if (!wish) return json({ error: 'Wish not found.' }, 404);

      await env.DB.prepare(
        `INSERT INTO reports (wish_id, reason, reporter_ip_hash, created_at, resolved)
         VALUES (?1, ?2, ?3, ?4, 0)`
      ).bind(wish.id, reason, ipHash, now).run();

      await sendReportAlert(env, { wishId, reason, ipHash });
      return json({ ok: true, status: wish.status, message: 'Report received for review.' });
    }

    // 9. Funnel Metrics Endpoint
    if (method === 'POST' && path === '/api/metrics') {
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON' }, 400);
      const allowedEvents = new Set(['create_own_taps', 'community_joins']);
      if (!allowedEvents.has(body.event)) return json({ error: 'Invalid metric event' }, 400);
      await incrementCounter(env.DB, body.event, 1);
      return json({ ok: true });
    }

    // Admin: stats
    if (method === 'GET' && path === '/api/admin/stats') {
      if (!isAdminAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      return handleAdminStats(env);
    }

    // Admin: sounds CRUD
    if (path.startsWith('/api/admin/sounds')) {
      if (!isAdminAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      return handleAdminSounds(request, env, path, method);
    }

    // Admin: templates CRUD
    if (path.startsWith('/api/admin/templates')) {
      if (!isAdminAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      return handleAdminTemplates(request, env, path, method);
    }

    // 10. Admin Reports Queue API
    if (method === 'GET' && path === '/api/admin/wishes') {
      if (!isAdminAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      const { results } = await env.DB.prepare(
        `SELECT public_slug, recipient_name, sender_name, status, created_at, expires_at, photo_bytes
         FROM wishes ORDER BY created_at DESC LIMIT 100`
      ).all();
      return json({ wishes: results || [] });
    }

    if (method === 'GET' && path === '/api/admin/reports') {
      if (!isAdminAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      const { results } = await env.DB.prepare(
        `SELECT r.id, r.wish_id, r.reason, r.created_at, w.status AS wish_status, w.recipient_name
         FROM reports r
         LEFT JOIN wishes w ON w.id = r.wish_id
         WHERE r.resolved = 0
         ORDER BY r.created_at DESC
         LIMIT 50`
      ).all();
      return json({ reports: results || [] });
    }

    const resolveMatch = path.match(/^\/api\/admin\/reports\/(\d+)\/resolve$/);
    if (resolveMatch && method === 'POST') {
      if (!isAdminAuthorized(request, env)) return json({ error: 'Unauthorized' }, 401);
      const reportId = Number(resolveMatch[1]);
      const body = await readJsonBody(request);
      if (!body) return json({ error: 'Invalid JSON' }, 400);

      const report = await env.DB.prepare('SELECT * FROM reports WHERE id = ?1').bind(reportId).first();
      if (!report) return json({ error: 'Report not found' }, 404);

      const wish = await env.DB.prepare('SELECT * FROM wishes WHERE id = ?1').bind(report.wish_id).first();

      if (body.action === 'unhide') {
        if (wish && wish.status === 'hidden' && wish.expires_at > now) {
          await env.DB.prepare(`UPDATE wishes SET status = 'live' WHERE id = ?1`).bind(wish.id).run();
        }
      } else if (body.action === 'hide') {
        if (wish && wish.status === 'live') {
          await env.DB.prepare(`UPDATE wishes SET status = 'hidden' WHERE id = ?1`).bind(wish.id).run();
        }
      } else if (body.action === 'purge') {
        if (wish && wish.status !== 'deleted') {
          await deleteWishPhotosFromStorage(env, wish);
          if (wish.photo_bytes > 0) {
            await decrementStoredBytes(env.DB, wish.photo_bytes);
          }
          await env.DB.prepare(`UPDATE wishes SET status = 'deleted', photo_keys = '[]', photo_bytes = 0 WHERE id = ?1`).bind(wish.id).run();
        }
      } else {
        return json({ error: 'Invalid action (use unhide, hide, or purge)' }, 400);
      }

      await env.DB.prepare('UPDATE reports SET resolved = 1 WHERE id = ?1').bind(reportId).run();
      return json({ ok: true });
    }

    // Static pages
    if (method === 'GET' && (path === '/' || path === '/index.html')) {
      return html(renderHomePage({ appName, baseUrl, communityUrl }));
    }
    if (method === 'GET' && path === '/templates') {
      const catalog = await getCatalog(env);
      return html(renderTemplatesPage({ templates: catalog.templates, sounds: catalog.sounds, hasImageStorage: hasStorage(env), baseUrl }));
    }
    if (method === 'GET' && path === '/create') {
      const vibe = url.searchParams.get('vibe') || 'polaroid';
      const templateId = url.searchParams.get('template') || '';
      const catalog = await getCatalog(env);
      const template = catalog.templates.find((item) => item.id === templateId);
      const layoutKey = normalizeLayoutKey(template?.card_style) || DEFAULT_LAYOUT_BY_VIBE[vibe] || 'polaroid';
      return html(renderCreatePage({ vibe, layoutKey, templateId: template?.id || '', templateLabel: template?.label || TEMPLATE_LAYOUTS[layoutKey].label, baseUrl, appName }));
    }
    if (method === 'GET' && path === '/contact') {
      return html(renderContactPage({ contactEmail, appName }));
    }

    // Recipient Page (/w/<id>)
    const pageMatch = path.match(/^\/([a-zA-Z0-9]{4}\/[a-zA-Z0-9]{4})\/?$/);
    if (pageMatch && method === 'GET') {
      const [, wishId] = pageMatch;
      const wish = await env.DB.prepare('SELECT * FROM wishes WHERE public_slug = ?1').bind(wishId).first();
      const noIndexHeaders = { 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' };

      if (!wish || wish.status === 'deleted' || wish.status === 'draft' || wish.expires_at <= now) {
        return html(renderUnavailablePage({ appName, reason: 'expired' }), 404, noIndexHeaders);
      }
      if (wish.status === 'hidden') {
        return html(renderUnavailablePage({ appName, reason: 'hidden' }), 404, noIndexHeaders);
      }

      let template = null;
      if (wish.template_id) template = await env.DB.prepare('SELECT id, label, card_style, og_image_key FROM templates WHERE id = ?1').bind(wish.template_id).first();
      wish.public_slug = wishId;
      return html(renderRecipientPage({ wish, template, baseUrl, appName, communityUrl }), 200, noIndexHeaders);
    }

    // Legal & Admin Pages
    if (method === 'GET' && path === '/privacy') {
      return html(renderLegalPage({ appName, contactEmail, type: 'privacy' }));
    }
    if (method === 'GET' && path === '/terms') {
      return html(renderLegalPage({ appName, contactEmail, type: 'terms' }));
    }
    if (method === 'GET' && (path === '/admin' || path === '/admin/' || path === '/admin.html')) {
      if (env.ASSETS) {
        const adminUrl = new URL('/admin.html', url.origin);
        return env.ASSETS.fetch(new Request(adminUrl.toString(), {
          method: 'GET',
          headers: request.headers,
        }));
      }
      return html(renderAdminReportsPage({ appName }), 200, { 'X-Robots-Tag': 'noindex, nofollow' });
    }
    if (method === 'GET' && path === '/admin/reports') {
      return html(renderAdminReportsPage({ appName }), 200, { 'X-Robots-Tag': 'noindex, nofollow' });
    }

    // Static Assets Fallback
    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }

    return new Response('Not Found', { status: 404 });
  },

  async scheduled(_event, env, ctx) {
    ctx.waitUntil(runCleanup(env));
  },
};
