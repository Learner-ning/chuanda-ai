import { timingSafeEqual } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { changes, empty, fail, json, MiB, missing, now, query, rows, uploadForm, uuid, wrongMethod } from './business-core.mjs';
import { generate, models, payload, reference } from './tryon-provider.mjs';

const categories = ['上装', '下装', '连衣裙', '鞋子'];
const allowed = ['avatar', 'garment', 'category', 'model'];
const timeout = () => fail(504, '试穿生成超时，请先核对生成记录，避免重复扣费。');

function authorized(request, secret) {
  let input;
  try { input = Buffer.from(decodeURIComponent(request.headers.get('X-Tryon-Passcode') || '')); }
  catch { return false; }
  const expected = Buffer.from(secret);
  return input.length === expected.length && timingSafeEqual(input, expected);
}

async function inputs(request) {
  const form = await uploadForm(request, 8 * MiB);
  const clothes = form.getAll('garment'), kinds = form.getAll('category');
  const selected = form.get('model') ?? 'standard';
  if ([...form.keys()].some(key => !allowed.includes(key)) || form.getAll('model').length > 1 ||
      typeof selected !== 'string' || !Object.hasOwn(models, selected)) throw fail(400, '请检查试穿模式或上传字段。');
  if (form.getAll('avatar').length !== 1 || clothes.length < 1 || clothes.length > 3 || kinds.length !== clothes.length ||
      kinds.some(kind => !categories.includes(kind))) throw fail(400, '请选择一张人物照和 1–3 件标明品类的单品。');
  const photos = await Promise.all([form.get('avatar'), ...clothes].map(reference));
  return { model: models[selected], kinds, photos };
}

async function reserve(db, mode, model) {
  const id = uuid(), start = now();
  const day = new Date(start + 8 * 3600000).toISOString().slice(0, 10);
  const key = mode === 'live' ? `wardrobe/tryon/${id}` : null;
  // A single conditional write serializes reservations even across Workers.
  const result = await query(db, `INSERT INTO tryon_attempts(id, day, mode, model, created_at, result_key)
    SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM tryon_attempts WHERE day=? AND mode=?) < 30`,
    id, day, mode, model, start, key, day, mode).run();
  if (!changes(result)) throw fail(429, '今日 30 次试穿额度已用完，请在北京时间零点后再试。');
  return { id, start, key };
}

export async function tryOn(request, env, transport = fetch) {
  const mode = env.TRYON_MODE === 'live' ? 'live' : 'mock';
  const secret = env.TRYON_PASSCODE?.trim();
  const configured = Boolean(secret && env.DB && (mode === 'mock' || (env.OPENROUTER_API_KEY?.trim() && env.PRIVATE_IMAGES)));
  if (request.method === 'GET') return json({ mode, configured });
  if (request.method !== 'POST') throw wrongMethod();
  const origin = request.headers.get('Origin');
  if ((origin && origin !== new URL(request.url).origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') throw fail(403, '请在衣帽间页面提交。');
  if (!configured) throw fail(503, '试穿服务尚未配置，请联系站主。');
  if (!authorized(request, secret)) throw fail(401, '试穿口令不正确，请重新输入。');
  if (request.headers.get('X-Tryon-Mode') !== mode) throw fail(409, '试穿模式已变更，请重新打开试穿窗口并确认。');

  const { model, kinds, photos } = await inputs(request);
  const body = mode === 'live' ? payload(model, kinds, photos) : null;
  const started = now(), signal = AbortSignal.timeout(120000);
  for (let attempt = 0; attempt < 2; attempt++) {
    if (signal.aborted) throw timeout();
    const { id, start, key } = await reserve(env.DB, mode, model);
    let cost = 0;
    try {
      let image;
      if (mode === 'mock') {
        image = new Blob([photos[0]], { type: 'image/jpeg' });
      } else {
        const result = await generate(body, env.OPENROUTER_API_KEY.trim(), signal, transport);
        image = result.image;
        cost = result.cost ?? (model === models.standard ? (20 + photos.length * 8) / 1000 : 0.045);
        await env.PRIVATE_IMAGES.put(key, image, { httpMetadata: { contentType: image.type } });
      }
      const finished = now();
      await query(env.DB, `UPDATE tryon_attempts SET status='succeeded',duration_ms=?,cost_usd=?,media_type=? WHERE id=?`,
        finished - start, cost, image.type, id).run();
      return new Response(image, { headers: {
        'Content-Type': image.type, 'Cache-Control': 'private, no-store', 'X-Tryon-Mode': mode,
        'X-Tryon-Model': model, 'X-Tryon-Cost-Usd': String(cost), 'X-Tryon-Duration-Ms': String(finished - started),
      } });
    } catch (cause) {
      const error = signal.aborted || cause.name === 'TimeoutError' ? timeout()
        : cause.status === 502 ? cause : fail(502, '生成或保存中断，请先核对生成记录再试。');
      await query(env.DB, `UPDATE tryon_attempts SET status='failed',duration_ms=?,cost_usd=?,error_status=?,result_key=NULL
        WHERE id=? AND status='running'`, now() - start, cause.cost ?? cost, error.status, id).run();
      if (attempt || !error.retryable || signal.aborted) throw error;
    }
  }
}

// Only the existing, Access-authenticated site administrator can read the
// private archive. A fitting passcode alone never grants read access.
export async function tryOnArchive(request, env, id) {
  if (!id) {
    if (request.method !== 'GET') throw wrongMethod();
    if (new URL(request.url).searchParams.get('view') === 'history') {
      const items = await rows(query(env.DB, `SELECT id,model,mode,status,created_at AS createdAt,cost_usd AS cost,
        duration_ms AS duration,error_status AS errorStatus FROM tryon_attempts ORDER BY created_at DESC LIMIT 100`));
      return json({ items });
    }
    const items = await rows(query(env.DB, `SELECT id,model,created_at AS createdAt,cost_usd AS cost,duration_ms AS duration
      FROM tryon_attempts WHERE result_key IS NOT NULL AND status='succeeded' ORDER BY created_at DESC`));
    return json({ items });
  }
  const item = await query(env.DB, `SELECT result_key,media_type FROM tryon_attempts
    WHERE id=? AND result_key IS NOT NULL AND status='succeeded'`, id).first();
  if (!item) throw missing();
  if (request.method === 'DELETE') {
    await env.PRIVATE_IMAGES.delete(item.result_key);
    await query(env.DB, 'UPDATE tryon_attempts SET result_key=NULL WHERE id=?', id).run();
    return empty();
  }
  if (request.method !== 'GET') throw wrongMethod();
  const object = await env.PRIVATE_IMAGES.get(item.result_key);
  if (!object) throw missing();
  return new Response(object.body, { headers: { 'Content-Type': item.media_type, 'Cache-Control': 'private, no-store' } });
}
