import { empty, fail, fields, json, jsonBody, missing, query, rows, text, wrongMethod } from './business-core.mjs';

export async function presets(request, db, owner, id) {
  if (!id && request.method === 'GET') {
    return json({ items: await rows(query(db, 'SELECT id, kind, name FROM presets WHERE owner=? ORDER BY kind,name', owner)) });
  }
  if (id && request.method === 'DELETE') {
    const result = await query(db, 'DELETE FROM presets WHERE owner=? AND id=?', owner, id).run();
    if (!result.meta.changes) throw missing();
    return empty();
  }
  const creating = !id && request.method === 'POST';
  if (!creating && !(id && request.method === 'PATCH')) throw wrongMethod();
  const body = await jsonBody(request);
  fields(body, creating ? ['name', 'kind'] : ['name']);
  const name = text(body.name, 'name', 80, true);
  if (creating && !['scene', 'pose'].includes(body.kind)) throw fail(400, '请选择场景或姿势。');
  try {
    if (creating) {
      const item = { id: crypto.randomUUID(), kind: body.kind, name };
      await query(db, 'INSERT INTO presets (id,owner,kind,name) VALUES (?,?,?,?)', item.id, owner, item.kind, name).run();
      return json(item, 201);
    }
    const item = await query(db, 'UPDATE presets SET name=? WHERE owner=? AND id=? RETURNING id,kind,name', name, owner, id).first();
    if (!item) throw missing();
    return json(item);
  } catch (error) {
    if (String(error.message).includes('UNIQUE constraint failed')) throw fail(409, '已经保存了同名预设。');
    throw error;
  }
}
