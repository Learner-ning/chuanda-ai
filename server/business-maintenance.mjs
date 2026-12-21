import { IMAGE_PREFIX, STALE_MS, now, query, rows } from './business-core.mjs';
import { dispatch, recoverJob } from './business-jobs.mjs';

async function sweep(env, binding) {
  const bucket = env[binding];
  const checkpoint = await query(env.DB, 'SELECT cursor FROM image_sweep_cursors WHERE bucket=?', binding).first();
  const page = await bucket.list({ prefix: IMAGE_PREFIX, limit: 100, ...(checkpoint?.cursor ? { cursor: checkpoint.cursor } : {}) });
  const pattern = binding === 'PUBLIC_IMAGES' ? /^wardrobe\/published\/[a-f0-9-]{36}\.jpg$/
    : /^wardrobe\/(?:(?:library|outfits)\/[a-f0-9-]{36}\.jpg|tryon\/[a-f0-9-]{36})$/;
  const keys = page.objects.map(object => object.key).filter(key => pattern.test(key));
  if (keys.length) {
    const referenced = binding === 'PUBLIC_IMAGES'
      ? `EXISTS (SELECT 1 FROM outfits WHERE public_key=k.value OR pending_key=k.value)`
      : `EXISTS (SELECT 1 FROM library WHERE image_key=k.value)
        OR EXISTS (SELECT 1 FROM outfits WHERE image_key=k.value)
        OR EXISTS (SELECT 1 FROM generation_jobs WHERE result_key=k.value AND status='running')
        OR EXISTS (SELECT 1 FROM tryon_attempts WHERE result_key=k.value)`;
    // Every new key is reserved before put; retirement is permanent. Read all
    // reference types at one D1 snapshot so a simultaneous handoff is safe.
    const retired = await rows(query(env.DB, `SELECT k.value AS key FROM json_each(?) k WHERE NOT (${referenced})`, JSON.stringify(keys)));
    if (retired.length) await bucket.delete(retired.map(row => row.key));
  }
  await query(env.DB, `INSERT INTO image_sweep_cursors(bucket,cursor) VALUES(?,?)
    ON CONFLICT(bucket) DO UPDATE SET cursor=excluded.cursor`, binding, page.truncated ? page.cursor : null).run();
}

export async function maintain(env) {
  const time = now(), cutoff = time - STALE_MS;
  await env.DB.batch([
    query(env.DB, `UPDATE tryon_attempts SET status='failed',duration_ms=?-created_at,error_status=504,result_key=NULL
      WHERE status='running' AND created_at<=?`, time, cutoff),
    query(env.DB, 'DELETE FROM library WHERE ready=0 AND created_at<=?', cutoff),
    query(env.DB, `UPDATE outfits SET pending_key=NULL,publish_started_at=NULL,publish_version=publish_version+1
      WHERE pending_key IS NOT NULL AND publish_started_at<=?`, cutoff),
  ]);
  const pending = await rows(query(env.DB, `SELECT id FROM generation_jobs WHERE status='queued' AND dispatch_after<=?
    ORDER BY dispatch_after,id LIMIT 10`, time));
  const stale = await rows(query(env.DB, `SELECT id,owner,result_key,started_at FROM generation_jobs WHERE status='running' AND started_at<=?
    ORDER BY started_at,id LIMIT 10`, cutoff));
  // Finish independent maintenance even if one bucket or one queue call fails.
  const work = [sweep(env, 'PUBLIC_IMAGES'), sweep(env, 'PRIVATE_IMAGES'),
    ...pending.map(job => dispatch(env, job.id)), ...stale.map(job => recoverJob(env, job))];
  const results = await Promise.allSettled(work);
  if (results.some(result => result.status === 'rejected')) throw Error('部分业务维护未完成，将于下次重试');
}
