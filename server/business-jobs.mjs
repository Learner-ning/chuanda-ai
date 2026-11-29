import {
  STALE_MS, changes, empty, fail, fields, imageKey, json, jsonBody, missing, now,
  query, rows, storeImage, tags, text, uuid, wrongMethod,
} from './business-core.mjs';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ACTIVE = "('queued','running')";

function quota(value, fallback) {
  if (value === undefined || value === '') return fallback;
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < 0) throw fail(503, '任务配额配置无效');
  return n;
}

function jobInput(body) {
  fields(body, ['avatarId', 'garmentId', 'title', 'scene', 'pose', 'tags']);
  return {
    avatarId: text(body.avatarId, 'avatarId', 64, true), garmentId: text(body.garmentId, 'garmentId', 64, true),
    title: text(body.title, 'title', 120, true), scene: text(body.scene, 'scene', 300, true),
    pose: text(body.pose, 'pose', 300, true), tags: tags(body.tags ?? []),
  };
}

function accepted(row, requestJson) {
  if (row.request_json !== requestJson) throw fail(409, '此幂等键已用于另一项任务');
  return json({ jobId: row.id, status: row.status }, 202);
}

// D1 is the durable outbox. A lost send or acknowledgement may produce a
// duplicate message. Only the consumer winning the queued → running CAS pays.
export async function dispatch(env, jobId) {
  const time = now();
  const claim = await query(env.DB, `UPDATE generation_jobs SET dispatch_after=?
    WHERE id=? AND status='queued' AND dispatch_after<=?`, time + 5 * MINUTE, jobId, time).run();
  if (!changes(claim)) return;
  try { await env.JOBS.send({ jobId }); }
  catch { /* maintain() retries after the dispatch lease expires. */ }
}

async function createJob(request, env, owner, imageProvider) {
  const key = request.headers.get('Idempotency-Key');
  if (!key || key.length > 128 || !/^[\x21-\x7e]+$/.test(key)) throw fail(400, '需要有效的 Idempotency-Key');
  const input = jobInput(await jsonBody(request));
  const requestJson = JSON.stringify(input);
  const lookup = () => query(env.DB, 'SELECT id,status,request_json FROM generation_jobs WHERE owner=? AND idempotency_key=?', owner, key).first();
  let job = await lookup();
  if (job) return accepted(job, requestJson);
  const adapter = imageProvider(env);
  if (typeof adapter.promptVersion !== 'string' || !adapter.promptVersion.trim()) throw fail(503, '生成服务缺少提示词版本');
  const time = now(), id = uuid();
  // Quotas, active inputs and uniqueness are all measured at the same write.
  // A cancellation still counts toward time-based limits, including a billed job.
  const inserted = await query(env.DB, `INSERT INTO generation_jobs
    (id,owner,idempotency_key,request_json,avatar_id,garment_id,avatar_key,garment_key,
     provider,model,prompt_version,outfit_id,result_key,status,created_at)
    SELECT ?,?,?,?,a.id,g.id,a.image_key,g.image_key,?,?,?,?,?,'queued',?
    FROM library a,library g
    WHERE a.id=? AND a.owner=? AND a.kind='avatar' AND a.ready=1
      AND g.id=? AND g.owner=? AND g.kind='garment' AND g.ready=1
      AND (SELECT COUNT(*) FROM generation_jobs WHERE owner=? AND created_at>=?)<?
      AND (SELECT COUNT(*) FROM generation_jobs WHERE owner=? AND created_at>?)<?
      AND (SELECT COUNT(*) FROM generation_jobs WHERE owner=? AND status IN ${ACTIVE})<?
    ON CONFLICT(owner,idempotency_key) DO NOTHING`,
  id, owner, key, requestJson, adapter.id, adapter.model, adapter.promptVersion, uuid(), imageKey('outfits'), time,
  input.avatarId, owner, input.garmentId, owner,
  owner, time - time % DAY, quota(env.DAILY_JOB_LIMIT, 20),
  owner, time - MINUTE, quota(env.MINUTE_JOB_LIMIT, 5), owner, quota(env.ACTIVE_JOB_LIMIT, 3)).run();
  if (!changes(inserted)) {
    job = await lookup();
    if (job) return accepted(job, requestJson);
    const inputs = await query(env.DB, `SELECT 1 FROM library a,library g WHERE a.id=? AND a.owner=? AND a.kind='avatar' AND a.ready=1
      AND g.id=? AND g.owner=? AND g.kind='garment' AND g.ready=1`, input.avatarId, owner, input.garmentId, owner).first();
    if (!inputs) throw missing();
    throw fail(429, '已达到生成任务限额，请稍后再试');
  }
  await dispatch(env, id);
  return json({ jobId: id, status: 'queued' }, 202);
}

export async function jobs(request, env, owner, id, imageProvider) {
  if (!id) {
    if (request.method === 'POST') return createJob(request, env, owner, imageProvider);
    if (request.method !== 'GET') throw wrongMethod();
    const result = await rows(query(env.DB, `SELECT j.id,j.status,j.error,j.created_at,json_extract(j.request_json,'$.title') AS title,o.id AS outfitId
      FROM generation_jobs j LEFT JOIN outfits o ON o.job_id=j.id WHERE j.owner=? ORDER BY j.created_at DESC,j.id`, owner));
    return json({ items: result.map(({ created_at, ...row }) => ({ ...row, createdAt: new Date(created_at).toISOString() })) });
  }
  if (request.method !== 'DELETE') throw wrongMethod();
  const cancelled = await query(env.DB, `UPDATE generation_jobs SET status='cancelled',finished_at=?
    WHERE id=? AND owner=? AND status IN ${ACTIVE}`, now(), id, owner).run();
  if (changes(cancelled)) return empty();
  const job = await query(env.DB, 'SELECT status FROM generation_jobs WHERE id=? AND owner=?', id, owner).first();
  if (!job) throw missing();
  if (job.status !== 'cancelled') throw fail(409, '任务已经结束');
  return empty();
}

async function markFailed(env, job, from, message) {
  await query(env.DB, `UPDATE generation_jobs SET status='failed',error=?,finished_at=? WHERE id=? AND owner=? AND status=?`,
    message, now(), job.id, job.owner, from).run();
}

async function finalize(env, job) {
  // Both writes succeed or roll back together, including when cancelled or
  // redelivered concurrently. A deleted outfit cannot be resurrected by replay.
  const time = now();
  await env.DB.batch([
    query(env.DB, `INSERT INTO outfits(id,job_id,owner,title,scene,pose,tags,image_key,created_at)
      SELECT outfit_id,id,owner,json_extract(request_json,'$.title'),json_extract(request_json,'$.scene'),
        json_extract(request_json,'$.pose'),json_extract(request_json,'$.tags'),result_key,?
      FROM generation_jobs WHERE id=? AND owner=? AND status='running'
      ON CONFLICT(job_id) DO NOTHING`, time, job.id, job.owner),
    query(env.DB, `UPDATE generation_jobs SET status='succeeded',finished_at=? WHERE id=? AND owner=? AND status='running'
      AND EXISTS (SELECT 1 FROM outfits WHERE job_id=? AND owner=?)`, time, job.id, job.owner, job.id, job.owner),
  ]);
}

export async function recoverJob(env, job) {
  if (await env.PRIVATE_IMAGES.head(job.result_key)) return finalize(env, job);
  if (job.started_at <= now() - STALE_MS) {
    await markFailed(env, job, 'running', '未能确认生成结果，本次任务已停止以避免重复计费');
  }
}

async function runJob(env, id, imageProvider, normalizeImage) {
  const job = await query(env.DB, 'SELECT * FROM generation_jobs WHERE id=?', id).first();
  if (!job || !['queued', 'running'].includes(job.status)) return;
  if (job.status === 'running') return recoverJob(env, job);
  let adapter;
  try { adapter = imageProvider(env); }
  catch { return markFailed(env, job, 'queued', '生成服务尚未配置'); }
  if (adapter.id !== job.provider || adapter.model !== job.model || adapter.promptVersion !== job.prompt_version) {
    return markFailed(env, job, 'queued', '任务所选的模型或提示词版本已变更，请重新创建任务');
  }
  let avatar, garment;
  try {
    const load = async key => (await env.PRIVATE_IMAGES.get(key))?.blob();
    [avatar, garment] = await Promise.all([load(job.avatar_key), load(job.garment_key)]);
  } catch (error) {
    await query(env.DB, `UPDATE generation_jobs SET preflight_failures=preflight_failures+1,
      status=CASE WHEN preflight_failures>=2 THEN 'failed' ELSE 'queued' END,
      error=CASE WHEN preflight_failures>=2 THEN '多次读取素材失败' ELSE NULL END,
      finished_at=CASE WHEN preflight_failures>=2 THEN ? ELSE NULL END WHERE id=? AND status='queued'`, now(), id).run();
    throw error;
  }
  if (!avatar || !garment) return markFailed(env, job, 'queued', '任务所需的素材图片缺失');
  // This write is the irreversible billing boundary. Never repeat generate()
  // after an ambiguous provider timeout, R2 timeout, or worker interruption.
  const started = await query(env.DB, `UPDATE generation_jobs SET status='running',started_at=?
    WHERE id=? AND owner=? AND status='queued'`, now(), id, job.owner).run();
  if (!changes(started)) return;
  const { scene, pose } = JSON.parse(job.request_json);
  let output;
  try { output = await adapter.generate({ avatar, garment, scene, pose, jobId: id }); }
  catch { return markFailed(env, job, 'running', '生成服务调用失败或超时，本次任务已停止以避免重复计费'); }
  let blob;
  try { blob = await normalizeImage(output); }
  catch { return markFailed(env, job, 'running', '生成结果未通过图片校验'); }
  if (!await query(env.DB, "SELECT 1 FROM generation_jobs WHERE id=? AND owner=? AND status='running'", id, job.owner).first()) return;
  await storeImage(env.PRIVATE_IMAGES, job.result_key, blob);
  await finalize(env, job);
}

export async function consume(batch, env, imageProvider, normalizeImage) {
  for (const message of batch.messages) {
    const jobId = message.body?.jobId;
    if (typeof jobId !== 'string' || !jobId || jobId.length > 64) { message.ack(); continue; }
    try {
      await runJob(env, jobId, imageProvider, normalizeImage);
      message.ack();
    } catch { message.retry({ delaySeconds: 60 }); }
  }
}
