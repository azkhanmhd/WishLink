function supabaseConfig(env) {
  const url = String(env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
  const serviceKey = String(env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const bucket = String(env.SUPABASE_BUCKET || '').trim();
  return url && serviceKey && bucket ? { url, serviceKey, bucket } : null;
}

export function hasStorage(env) {
  return Boolean(env.PHOTOS_BUCKET || supabaseConfig(env));
}

function assetKey(provider, key) {
  return `${provider}:${key}`;
}

function parseAssetKey(storedKey) {
  const value = String(storedKey || '');
  const match = value.match(/^(r2|supabase):(.*)$/);
  return match ? { provider: match[1], key: match[2] } : { provider: 'r2', key: value };
}

function encodedPath(key) {
  return key.split('/').map(encodeURIComponent).join('/');
}

function supabaseHeaders(config, extra = {}) {
  return {
    apikey: config.serviceKey,
    Authorization: `Bearer ${config.serviceKey}`,
    ...extra,
  };
}

async function supabaseRequest(config, path, init = {}) {
  return fetch(`${config.url}/storage/v1/${path}`, {
    ...init,
    headers: supabaseHeaders(config, init.headers || {}),
  });
}

export async function storeAsset(env, key, body, contentType) {
  if (env.PHOTOS_BUCKET) {
    try {
      await env.PHOTOS_BUCKET.put(key, body, { httpMetadata: { contentType } });
      return assetKey('r2', key);
    } catch {
      // If R2 is configured but temporarily unavailable, use configured Supabase Storage.
    }
  }
  const config = supabaseConfig(env);
  if (!config) return null;
  try {
    const response = await supabaseRequest(config, `object/${encodeURIComponent(config.bucket)}/${encodedPath(key)}`, {
      method: 'POST',
      headers: { 'Content-Type': contentType, 'x-upsert': 'true' },
      body,
    });
    return response.ok ? assetKey('supabase', key) : null;
  } catch {
    return null;
  }
}

export async function readAsset(env, storedKey, fallbackType = 'application/octet-stream', cacheControl = 'public, max-age=86400') {
  const { provider, key } = parseAssetKey(storedKey);
  const r2 = provider === 'r2' ? env.PHOTOS_BUCKET : null;
  if (r2) {
    try {
      const object = await r2.get(key);
      if (!object) return new Response('Not Found', { status: 404 });
      const headers = new Headers();
      object.writeHttpMetadata(headers);
      if (!headers.get('Content-Type')) headers.set('Content-Type', fallbackType);
      headers.set('Cache-Control', cacheControl);
      return new Response(object.body, { status: 200, headers });
    } catch {
      // Fall through to Supabase when available.
    }
  }
  const config = supabaseConfig(env);
  if (!config || (provider === 'supabase' && !config)) {
    return new Response(JSON.stringify({ error: 'Image storage is not configured for this deployment.' }), {
      status: 503, headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
  try {
    const response = await supabaseRequest(config, `object/authenticated/${encodeURIComponent(config.bucket)}/${encodedPath(key)}`);
    if (response.status === 404) return new Response('Not Found', { status: 404 });
    if (!response.ok) return new Response('Image storage is temporarily unavailable.', { status: 503 });
    const headers = new Headers();
    const contentType = response.headers.get('Content-Type');
    headers.set('Content-Type', contentType || fallbackType);
    headers.set('Cache-Control', cacheControl);
    return new Response(response.body, { status: 200, headers });
  } catch {
    return new Response('Image storage is temporarily unavailable.', { status: 503 });
  }
}

export async function deleteAssets(env, storedKeys) {
  const grouped = new Map();
  for (const storedKey of storedKeys || []) {
    const parsed = parseAssetKey(storedKey);
    if (!grouped.has(parsed.provider)) grouped.set(parsed.provider, []);
    grouped.get(parsed.provider).push(parsed.key);
  }
  const r2Keys = grouped.get('r2') || [];
  if (r2Keys.length && env.PHOTOS_BUCKET) {
    try { await env.PHOTOS_BUCKET.delete(r2Keys); } catch { /* Best effort cleanup */ }
  }
  const config = supabaseConfig(env);
  const supabaseKeys = grouped.get('supabase') || [];
  if (!env.PHOTOS_BUCKET && config) supabaseKeys.push(...r2Keys);
  if (supabaseKeys.length && config) {
    try {
      await supabaseRequest(config, `object/${encodeURIComponent(config.bucket)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prefixes: supabaseKeys }),
      });
    } catch { /* Best effort cleanup */ }
  }
}

export async function listThumbnailAssets(env) {
  if (env.PHOTOS_BUCKET) {
    try {
      const result = await env.PHOTOS_BUCKET.list({ prefix: 'template-assets/', limit: 1000 });
      return (result.objects || []).map((item) => ({ key: assetKey('r2', item.key), size: item.size }));
    } catch {
      // Try Supabase as the configured fallback.
    }
  }
  const config = supabaseConfig(env);
  if (!config) return null;
  try {
    const response = await supabaseRequest(config, `object/list/${encodeURIComponent(config.bucket)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ prefix: 'template-assets/', limit: 1000, offset: 0, sortBy: { column: 'name', order: 'asc' } }),
    });
    if (!response.ok) return null;
    const objects = await response.json();
    return objects.map((item) => ({ key: assetKey('supabase', `template-assets/${item.name}`), size: item.metadata?.size || 0 }));
  } catch {
    return null;
  }
}
