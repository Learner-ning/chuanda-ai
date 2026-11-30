import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { admin, fixture, req } from './business-fixture.mjs';

const library = admin + 'library';
const combinations = admin + 'combinations';

test('0004 preserves legacy assets and image keys and assigns owned to existing rows', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrate = file => db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  for (const file of ['0001_business.sql', '0002_presets.sql', '0003_job_prompt_version.sql']) migrate(file);
  db.exec(`INSERT INTO library (id,owner,name,kind,category,color,season,tags,image_key,ready,created_at)
    VALUES ('legacy','alice','连衣裙','garment','裙装','绿','春','["轻薄"]','wardrobe/library/old.jpg',1,123)`);
  const original = { ...db.prepare('SELECT * FROM library').get() };
  migrate('0004_personal_wardrobe.sql');
  assert.deepEqual({ ...db.prepare('SELECT * FROM library').get() }, { ...original, source: 'owned' });
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM personal_combinations').get().n, 0);
  assert.throws(() => db.exec("UPDATE library SET source='other'"), /CHECK constraint failed/);
});

test('library upload, list and patch expose validated owner-scoped garment ownership', async t => {
  const { api, read, upload } = fixture(t);
  const owned = await upload('garment');
  const item = await upload('garment', 'alice', 'considering');
  assert.equal(owned.source, 'owned');
  assert.equal(item.source, 'considering');
  const path = `${library}/${item.id}`;
  const rename = await api(req(path, 'PATCH', { name: 'linen' }));
  assert.equal((await rename.json()).source, 'considering');
  await assert.rejects(api(req(path, 'PATCH', { source: 'owned' }), 'bob'), { status: 404 });
  for (const source of ['', 'other', null]) {
    await assert.rejects(api(req(path, 'PATCH', { source })), { status: 400 });
  }
  await assert.rejects(upload('garment', 'alice', 'other'), { status: 400 });
  assert.equal((await (await api(req(path, 'PATCH', { source: 'owned' }))).json()).source, 'owned');
  assert.deepEqual((await read(library)).items.map(row => row.source), ['owned', 'owned']);
  assert.deepEqual(await read(library, 'bob'), { items: [] });
});

test('private combinations round-trip all recipe keys and protect assets until the last reference is removed', async t => {
  const { api, read, upload } = fixture(t);
  const avatarId = (await upload('avatar')).id;
  const topId = (await upload('garment')).id;
  const bottomId = (await upload('garment', 'alice', 'considering')).id;
  const dressId = (await upload('garment')).id;
  const separates = { title: '春装', avatarId, topId, bottomId, dressId: '', pose: '正面' };
  const response = await api(req(combinations, 'POST', { ...separates, title: ' 春装 ' }));
  assert.equal(response.status, 201);
  const saved = await response.json();
  assert.equal(typeof saved.id, 'string');
  assert.ok(saved.id.length > 0);
  assert.deepEqual(saved, { ...separates, id: saved.id });
  const dress = { title: '夏装', avatarId, dressId, pose: '侧身' };
  const second = await (await api(req(combinations, 'POST', dress))).json();
  assert.deepEqual(second, { ...dress, id: second.id, topId: '', bottomId: '' });
  const listed = await read(combinations);
  assert.deepEqual(new Set(listed.items.map(row => row.id)), new Set([saved.id, second.id]));
  assert.deepEqual(listed.items.find(row => row.id === saved.id), saved);
  assert.deepEqual(listed.items.find(row => row.id === second.id), second);
  assert.deepEqual(await read(combinations + '?owner=alice', 'bob'), { items: [] });
  await assert.rejects(api(req(combinations), null), { status: 401 });
  await assert.rejects(api(req(combinations, 'POST', separates), null), { status: 401 });
  await assert.rejects(api(req(`${combinations}/${saved.id}`, 'DELETE'), 'bob'), { status: 404 });
  assert.deepEqual(await read('/api/showcase', null), { items: [] });
  for (const id of [avatarId, topId, bottomId, dressId]) {
    await assert.rejects(api(req(`${library}/${id}`, 'DELETE')), { status: 409, message: /先删除.*搭配/ });
  }
  await assert.rejects(api(req(`${library}/${avatarId}`, 'PATCH', { kind: 'garment', name: '错误' })), { status: 409 });
  const avatar = (await read(library)).items.find(row => row.id === avatarId);
  assert.equal(avatar.name, 'avatar');
  assert.equal(avatar.kind, 'avatar');
  const updated = await (await api(req(`${library}/${bottomId}`, 'PATCH', { source: 'owned', kind: 'garment' }))).json();
  assert.equal(updated.source, 'owned');
  assert.equal((await api(req(`${combinations}/${saved.id}`, 'DELETE'))).status, 204);
  assert.deepEqual(await read(combinations), { items: [second] });
  for (const id of [topId, bottomId]) assert.equal((await api(req(`${library}/${id}`, 'DELETE'))).status, 204);
  await assert.rejects(api(req(`${library}/${avatarId}`, 'DELETE')), { status: 409 });
  assert.equal((await api(req(`${combinations}/${second.id}`, 'DELETE'))).status, 204);
  assert.equal((await api(req(`${library}/${avatarId}`, 'DELETE'))).status, 204);
  await assert.rejects(api(req(`${combinations}/${second.id}`, 'DELETE')), { status: 404 });
});

test('saving a recipe and changing its garment kind concurrently cannot both commit', async t => {
  const { api, read, upload } = fixture(t);
  const avatarId = (await upload('avatar')).id;
  const topId = (await upload('garment')).id;
  const input = { title: '通勤', pose: '正面', avatarId, topId };
  const [save, reclassify] = await Promise.allSettled([
    api(req(combinations, 'POST', input)), api(req(`${library}/${topId}`, 'PATCH', { kind: 'avatar' })),
  ]);
  const { items } = await read(combinations);
  const garment = (await read(library)).items.find(item => item.id === topId);
  if (save.status === 'fulfilled') {
    assert.equal(save.value.status, 201);
    assert.equal(reclassify.reason.status, 409);
    assert.deepEqual(items, [await save.value.json()]);
    assert.equal(garment.kind, 'garment');
  } else {
    assert.equal(save.reason.status, 404);
    assert.equal(reclassify.value.status, 200);
    assert.deepEqual(items, []);
    assert.equal(garment.kind, 'avatar');
  }
});

test('invalid combinations leave no rows and private, missing and unready references are indistinguishable', async t => {
  const { api, env, read, upload } = fixture(t);
  const avatarId = (await upload('avatar')).id;
  const topId = (await upload('garment')).id;
  const foreignAvatar = (await upload('avatar', 'bob')).id;
  const foreignGarment = (await upload('garment', 'bob')).id;
  const pendingAvatar = (await upload('avatar')).id;
  const pendingGarment = (await upload('garment')).id;
  env.DB.raw.prepare('UPDATE library SET ready=0 WHERE id IN (?,?)').run(pendingAvatar, pendingGarment);
  const valid = { title: '日常', avatarId, topId, pose: '行走' };
  for (const overrides of [
    { owner: 'bob' }, { title: ' ' }, { title: 't'.repeat(121) }, { avatarId: '' }, { pose: '站立' },
    { topId: '', bottomId: '', dressId: '' }, { bottomId: topId }, { dressId: topId },
    { topId: '', bottomId: topId, dressId: topId }, { dressId: 10 },
  ]) {
    await assert.rejects(api(req(combinations, 'POST', { ...valid, ...overrides })), { status: 400 });
  }
  for (const overrides of [
    { avatarId: foreignAvatar }, { avatarId: pendingAvatar }, { avatarId: topId }, { avatarId: 'missing' },
    { bottomId: foreignGarment }, { topId: '', dressId: pendingGarment }, { topId: avatarId }, { topId: 'missing' },
  ]) {
    await assert.rejects(api(req(combinations, 'POST', { ...valid, ...overrides })), { status: 404, message: '资源不存在' });
  }
  assert.deepEqual(await read(combinations), { items: [] });
  const single = await (await api(req(combinations, 'POST', { ...valid, topId: '', bottomId: topId }))).json();
  assert.deepEqual(single, { ...valid, id: single.id, topId: '', bottomId: topId, dressId: '' });
});
