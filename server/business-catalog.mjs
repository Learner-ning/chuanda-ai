import {
  MiB, changes, discard, empty, fail, fields, image, imageKey, json, jsonBody,
  missing, now, query, rows, storeImage, tags, text, uploadForm, uuid, wrongMethod,
} from './business-core.mjs';

const libraryFields = ['name', 'kind', 'category', 'color', 'season', 'tags', 'source'];
const combinationUsingAsset = `SELECT 1 FROM personal_combinations
  WHERE owner=? AND ? IN (avatar_id, top_id, bottom_id, dress_id)`;

function libraryValue(key, value) {
  if (key === 'kind') {
    if (!['avatar', 'garment'].includes(value)) throw fail(400, '素材类型无效');
    return value;
  }
  if (key === 'source') {
    if (value === undefined) return 'owned';
    if (!['owned', 'considering'].includes(value)) throw fail(400, '衣物归属无效');
    return value;
  }
  if (key === 'tags') {
    const list = typeof value === 'string' ? value.split(',').map(t => t.trim()).filter(Boolean) : value;
    return JSON.stringify(tags(list));
  }
  return text(value, key, key === 'name' ? 120 : 80, key === 'name');
}

function libraryDto(item) {
  return {
    id: item.id, name: item.name, kind: item.kind, source: item.source, category: item.category, color: item.color,
    season: item.season, tags: JSON.parse(item.tags), createdAt: new Date(item.created_at).toISOString(),
    imageUrl: `/api/admin/library/${item.id}/image`,
  };
}

async function upload(request, env, owner, normalizeImage) {
  const form = await uploadForm(request);
  for (const key of new Set(form.keys())) {
    if (!['image', ...libraryFields].includes(key) || form.getAll(key).length !== 1) throw fail(400, '上传字段无效');
  }
  const file = form.get('image');
  if (!(file instanceof Blob) || !file.size) throw fail(400, '请选择图片');
  if (file.size > 2 * MiB) throw fail(413, '上传图片不能超过 2 MiB');
  const values = libraryFields.map(key => libraryValue(key, form.get(key) ?? (key === 'tags' ? [] : undefined)));
  const blob = await normalizeImage(file);
  const id = uuid(), key = imageKey('library');
  await query(env.DB, `INSERT INTO library
    (id, owner, name, kind, category, color, season, tags, source, image_key, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`, id, owner, ...values, key, now()).run();
  try {
    await storeImage(env.PRIVATE_IMAGES, key, blob);
    const ready = await query(env.DB, `UPDATE library SET ready=1 WHERE id=? AND owner=? AND ready=0 RETURNING *`, id, owner).first();
    if (!ready) throw fail(409, '上传已失效，请重新上传');
    return json(libraryDto(ready), 201);
  } catch (error) {
    // A lost D1 response can mean the ready transition already committed.
    const removed = await query(env.DB, 'DELETE FROM library WHERE id=? AND owner=? AND ready=0', id, owner).run();
    if (changes(removed)) await discard(env.PRIVATE_IMAGES, [key]);
    throw error;
  }
}

export async function library(request, env, owner, id, isImage, normalizeImage) {
  if (!id) {
    if (request.method === 'POST') return upload(request, env, owner, normalizeImage);
    if (request.method !== 'GET') throw wrongMethod();
    const items = await rows(query(env.DB, 'SELECT * FROM library WHERE owner=? AND ready=1 ORDER BY created_at DESC, id', owner));
    return json({ items: items.map(libraryDto) });
  }
  const item = await query(env.DB, 'SELECT * FROM library WHERE id=? AND owner=? AND ready=1', id, owner).first();
  if (!item) throw missing();
  if (isImage) {
    if (request.method !== 'GET') throw wrongMethod();
    return image(await env.PRIVATE_IMAGES.get(item.image_key), true);
  }
  if (request.method === 'DELETE') {
    const removed = await query(env.DB, `DELETE FROM library WHERE id=? AND owner=? AND NOT EXISTS (
      SELECT 1 FROM generation_jobs WHERE (avatar_id=? OR garment_id=?) AND status IN ('queued','running'))
      AND NOT EXISTS (${combinationUsingAsset})`, id, owner, id, id, owner, id).run();
    if (!changes(removed)) {
      if (await query(env.DB, combinationUsingAsset, owner, id).first()) throw fail(409, '请先删除引用此素材的已保存搭配，再删除素材。');
      throw fail(409, '素材正在被使用或已删除');
    }
    await discard(env.PRIVATE_IMAGES, [item.image_key]);
    return empty();
  }
  if (request.method !== 'PATCH') throw wrongMethod();
  const body = await jsonBody(request);
  const keys = fields(body, libraryFields);
  const updated = await query(env.DB, `UPDATE library SET ${keys.map(k => `${k}=?`).join(', ')}
    WHERE id=? AND owner=? AND ready=1 AND (kind=COALESCE(?,kind) OR NOT EXISTS (${combinationUsingAsset}))
    RETURNING *`, ...keys.map(k => libraryValue(k, body[k])), id, owner, body.kind ?? null, owner, id).first();
  if (!updated) {
    if (await query(env.DB, combinationUsingAsset, owner, id).first()) throw fail(409, '请先删除引用此素材的已保存搭配，再修改素材类型。');
    throw missing();
  }
  return json(libraryDto(updated));
}

function outfitDto(row, admin) {
  const item = {
    id: row.id, title: row.title, scene: row.scene, tags: JSON.parse(row.tags),
    imageUrl: `/api/${admin ? 'admin/outfits' : 'showcase'}/${row.id}/image`,
  };
  if (admin) Object.assign(item, {
    published: row.public_key !== null, pose: row.pose, jobId: row.job_id,
    createdAt: new Date(row.created_at).toISOString(),
  });
  return item;
}

export async function showcase(request, env, id, isImage) {
  if (request.method !== 'GET') throw wrongMethod();
  if (!id) {
    const filter = new URL(request.url).searchParams;
    const scene = text(filter.get('scene'), 'scene', 300), tag = text(filter.get('tag'), 'tag', 48);
    const items = await rows(query(env.DB, `SELECT id,title,scene,tags FROM outfits
      WHERE public_key IS NOT NULL AND (?='' OR scene=?)
        AND (?='' OR EXISTS (SELECT 1 FROM json_each(outfits.tags) WHERE value=?))
      ORDER BY created_at DESC,id`, scene, scene, tag, tag));
    return json({ items: items.map(row => outfitDto(row, false)) });
  }
  if (!isImage) throw missing();
  const row = await query(env.DB, 'SELECT public_key FROM outfits WHERE id=? AND public_key IS NOT NULL', id).first();
  if (!row) throw missing();
  const object = await env.PUBLIC_IMAGES.get(row.public_key);
  // A withdrawal or a new publication can interleave while R2 is reading.
  if (!object || !await query(env.DB, 'SELECT 1 FROM outfits WHERE id=? AND public_key=?', id, row.public_key).first()) throw missing();
  return image(object, false);
}

async function setPublished(env, owner, item, published) {
  if (!published) {
    const updated = await query(env.DB, `UPDATE outfits SET public_key=NULL,pending_key=NULL,publish_started_at=NULL,publish_version=publish_version+1
      WHERE id=? AND owner=? RETURNING *`, item.id, owner).first();
    if (!updated) throw missing();
    await discard(env.PUBLIC_IMAGES, [item.public_key, item.pending_key]);
    return updated;
  }
  if (item.public_key) return item;
  const key = imageKey('published');
  const reserved = await query(env.DB, `UPDATE outfits SET pending_key=?,publish_started_at=?,publish_version=publish_version+1
    WHERE id=? AND owner=? AND public_key IS NULL AND publish_version=?`, key, now(), item.id, owner, item.publish_version).run();
  if (!changes(reserved)) {
    const latest = await query(env.DB, 'SELECT * FROM outfits WHERE id=? AND owner=?', item.id, owner).first();
    if (!latest) throw missing();
    if (latest.public_key) return latest;
    throw fail(409, '发布状态已变更');
  }
  try {
    const object = await env.PRIVATE_IMAGES.get(item.image_key);
    if (!object) throw fail(503, '作品图片暂不可用');
    await storeImage(env.PUBLIC_IMAGES, key, object.body);
    const publishedItem = await query(env.DB, `UPDATE outfits SET public_key=?,pending_key=NULL,publish_started_at=NULL
      WHERE id=? AND owner=? AND pending_key=? RETURNING *`, key, item.id, owner, key).first();
    if (publishedItem) return publishedItem;
    await discard(env.PUBLIC_IMAGES, [key]);
    throw fail(409, '发布操作已被新的操作取代');
  } catch (error) {
    // Clear only this attempt. An ambiguous commit must never delete a live copy.
    await query(env.DB, `UPDATE outfits SET pending_key=NULL,publish_started_at=NULL
      WHERE id=? AND owner=? AND pending_key=?`, item.id, owner, key).run();
    throw error;
  }
}

export async function outfits(request, env, owner, id, isImage) {
  if (!id) {
    if (request.method !== 'GET') throw wrongMethod();
    const items = await rows(query(env.DB, 'SELECT * FROM outfits WHERE owner=? ORDER BY created_at DESC,id', owner));
    return json({ items: items.map(row => outfitDto(row, true)) });
  }
  const item = await query(env.DB, 'SELECT * FROM outfits WHERE id=? AND owner=?', id, owner).first();
  if (!item) throw missing();
  if (isImage) {
    if (request.method !== 'GET') throw wrongMethod();
    return image(await env.PRIVATE_IMAGES.get(item.image_key), true);
  }
  if (request.method === 'DELETE') {
    await query(env.DB, 'DELETE FROM outfits WHERE id=? AND owner=?', id, owner).run();
    await Promise.all([discard(env.PRIVATE_IMAGES, [item.image_key]), discard(env.PUBLIC_IMAGES, [item.public_key, item.pending_key])]);
    return empty();
  }
  if (request.method !== 'PATCH') throw wrongMethod();
  const body = await jsonBody(request);
  if (Object.hasOwn(body, 'published')) {
    fields(body, ['published']);
    if (typeof body.published !== 'boolean') throw fail(400, 'published 应为布尔值');
    return json(outfitDto(await setPublished(env, owner, item, body.published), true));
  }
  const keys = fields(body, ['title', 'tags']);
  const updated = await query(env.DB, `UPDATE outfits SET ${keys.map(k => `${k}=?`).join(', ')} WHERE id=? AND owner=? RETURNING *`,
    ...keys.map(k => k === 'title' ? text(body.title, k, 120, true) : JSON.stringify(tags(body.tags))), id, owner).first();
  if (!updated) throw missing();
  return json(outfitDto(updated, true));
}
