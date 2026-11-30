import { changes, empty, fail, fields, json, jsonBody, missing, now, query, rows, text, uuid, wrongMethod } from './business-core.mjs';

const recipeFields = `id, title, avatar_id AS avatarId, COALESCE(top_id,'') AS topId,
  COALESCE(bottom_id,'') AS bottomId, COALESCE(dress_id,'') AS dressId, pose`;

export async function combinations(request, db, owner, id) {
  if (id) {
    if (request.method !== 'DELETE') throw wrongMethod();
    const removed = await query(db, 'DELETE FROM personal_combinations WHERE owner=? AND id=?', owner, id).run();
    if (!changes(removed)) throw missing();
    return empty();
  }
  if (request.method === 'GET') {
    const items = await rows(query(db, `SELECT ${recipeFields} FROM personal_combinations
      WHERE owner=? ORDER BY created_at DESC,id`, owner));
    return json({ items });
  }
  if (request.method !== 'POST') throw wrongMethod();
  const body = await jsonBody(request);
  fields(body, ['title', 'avatarId', 'topId', 'bottomId', 'dressId', 'pose']);
  const title = text(body.title, 'title', 120, true);
  const avatarId = text(body.avatarId, 'avatarId', 64, true);
  const topId = text(body.topId, 'topId', 64) || null;
  const bottomId = text(body.bottomId, 'bottomId', 64) || null;
  const dressId = text(body.dressId, 'dressId', 64) || null;
  const { pose } = body;
  if (!['正面', '行走', '侧身'].includes(pose)) throw fail(400, '请选择正面、行走或侧身。');
  const garments = [topId, bottomId, dressId].filter(Boolean);
  if (!garments.length) throw fail(400, '请至少选择一件衣物。');
  if (dressId && garments.length > 1) throw fail(400, '连衣裙不能与上装或下装同时使用。');
  if (topId && topId === bottomId) throw fail(400, '上装和下装不能使用同一件衣物。');

  // Check the current rows and reserve their references in the same D1 write.
  const recipe = await query(db, `INSERT INTO personal_combinations
    (id,owner,title,avatar_id,top_id,bottom_id,dress_id,pose,created_at)
    SELECT ?,a.owner,?,a.id,?,?,?,?,? FROM library a
    WHERE a.owner=? AND a.id=? AND a.kind='avatar' AND a.ready=1
      AND (SELECT COUNT(*) FROM library g WHERE g.owner=a.owner AND g.kind='garment'
        AND g.ready=1 AND g.id IN (?,?,?))=?
    RETURNING ${recipeFields}`, uuid(), title, topId, bottomId, dressId, pose, now(), owner, avatarId,
  topId, bottomId, dressId, garments.length).first();
  if (!recipe) throw missing();
  return json(recipe, 201);
}
