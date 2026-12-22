import { CLEANUP_BATCH_SIZE } from './constants.js';
import { decrementStoredBytes } from './security.js';
import { deleteAssets } from './storage.js';

/**
 * Hourly cron cleanup:
 * Deletes up to 50 expired live wishes AND expired draft wishes (>1 hour old).
 * Deletes R2 photo objects first, decrements stored_bytes, then removes D1 rows.
 */
export async function runCleanup(env, nowSeconds = Math.floor(Date.now() / 1000)) {
  const { results } = await env.DB.prepare(
    `SELECT id, status, photo_keys, photo_bytes
     FROM wishes
     WHERE status IN ('live', 'draft') AND expires_at <= ?1
     ORDER BY expires_at ASC
     LIMIT ?2`
  )
    .bind(nowSeconds, CLEANUP_BATCH_SIZE)
    .all();

  if (!results || results.length === 0) {
    return { deletedCount: 0, freedBytes: 0 };
  }

  let freedBytes = 0;
  const idsToDelete = [];

  for (const row of results) {
    let keys = [];
    try {
      keys = JSON.parse(row.photo_keys || '[]');
    } catch {
      keys = [];
    }

    if (Array.isArray(keys) && keys.length > 0) await deleteAssets(env, keys);

    // Only live wishes incremented stored_bytes on publish
    if (row.status === 'live' && row.photo_bytes > 0) {
      freedBytes += row.photo_bytes;
    }

    idsToDelete.push(row.id);
  }

  if (freedBytes > 0) {
    await decrementStoredBytes(env.DB, freedBytes);
  }

  const placeholders = idsToDelete.map((_, idx) => `?${idx + 1}`).join(', ');
  await env.DB.prepare(`DELETE FROM wishes WHERE id IN (${placeholders})`)
    .bind(...idsToDelete)
    .run();

  return { deletedCount: idsToDelete.length, freedBytes };
}
