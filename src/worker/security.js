export function getClientIp(request) {
  const cfIp = request.headers.get('CF-Connecting-IP');
  if (cfIp) return cfIp.trim();
  const xff = request.headers.get('X-Forwarded-For');
  if (xff) return xff.split(',')[0].trim();
  return '127.0.0.1';
}

export async function verifyTurnstile(token, ip, env) {
  const secret = env.TURNSTILE_SECRET_KEY;
  if (!secret) {
    // Allow local tests when Turnstile secret is not configured
    return env.ALLOW_DEV_BYPASS === 'true';
  }
  if (!token || typeof token !== 'string') {
    return false;
  }
  // Cloudflare dummy test secret always passes in local/test environments
  if (secret === '1x0000000000000000000000000000000AA' && token === 'test-turnstile-token') {
    return true;
  }

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  if (ip) form.append('remoteip', ip);

  try {
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    if (!res.ok) return false;
    const data = await res.json();
    return Boolean(data.success);
  } catch {
    return false;
  }
}

export function getUtcDayKey(nowSeconds) {
  return new Date(nowSeconds * 1000).toISOString().slice(0, 10);
}

/**
 * Atomically checks and increments a daily per-IP counter in D1.
 * Returns true if allowed, false if daily limit has been reached.
 */
export async function checkAndIncrementDailyLimit(db, prefix, ipHash, limit, nowSeconds) {
  const day = getUtcDayKey(nowSeconds);
  const key = `${prefix}:${day}:${ipHash}`;
  const row = await db
    .prepare(
      `INSERT INTO counters (key, value) VALUES (?1, 1)
       ON CONFLICT(key) DO UPDATE SET value = value + 1
       WHERE counters.value < ?2
       RETURNING value`
    )
    .bind(key, limit)
    .first();
  return Boolean(row);
}

export async function incrementCounter(db, key, delta = 1) {
  await db
    .prepare(
      `INSERT INTO counters (key, value) VALUES (?1, ?2)
       ON CONFLICT(key) DO UPDATE SET value = MAX(0, counters.value + ?2)`
    )
    .bind(key, delta)
    .run();
}

export async function decrementStoredBytes(db, bytes) {
  if (!bytes || bytes <= 0) return;
  await db
    .prepare(
      `INSERT INTO counters (key, value) VALUES ('stored_bytes', 0)
       ON CONFLICT(key) DO UPDATE SET value = MAX(0, counters.value - ?1)`
    )
    .bind(bytes)
    .run();
}
