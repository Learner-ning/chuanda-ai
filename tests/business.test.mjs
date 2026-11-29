import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { jobs as handleJobs } from '../server/business-jobs.mjs';
import { maintain } from '../server/business.mjs';
import { admin, fixture, gate, req, sample } from './business-fixture.mjs';

const errorStatus = status => error => error instanceof Error && error.status === status;
const collection = admin + 'library';
const jobs = admin + 'jobs';
const outfits = admin + 'outfits';

test('素材上传、编辑、受控取图及跨身份的查询与写入', async t => {
  const { api, read, upload } = fixture(t);
  await assert.rejects(api(req(collection), null), errorStatus(401));
  const asset = await upload('avatar');
  assert.deepEqual(asset.tags, ['日常', '春季']);
  const path = `${collection}/${asset.id}`;
  assert.deepEqual((await read(collection)).items, [asset]);
  assert.deepEqual((await read(collection, 'bob')).items, []);
  const image = await api(req(asset.imageUrl));
  assert.equal(image.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(image.headers.get('Content-Type'), 'image/jpeg');
  const data = new Uint8Array(await image.arrayBuffer());
  assert.deepEqual([...data.slice(0, 2)], [255, 216]);
  for (const request of [req(asset.imageUrl), req(path, 'PATCH', { name: '改' }), req(path, 'DELETE')]) {
    await assert.rejects(api(request, 'bob'), errorStatus(404));
  }
  const updated = await (await api(req(path, 'PATCH', { name: '肖像', tags: [' A ', 'A'] }))).json();
  assert.equal(updated.name, '肖像'); assert.deepEqual(updated.tags, ['A']);
  await assert.rejects(api(req(path, 'PATCH', { owner: 'bob' })), errorStatus(400));
  assert.equal((await api(req(path, 'DELETE'))).status, 204);
  await assert.rejects(api(req(asset.imageUrl)), errorStatus(404));
});

test('无效 JSON、截断 multipart、流式体积上限、错误图片和未配置服务', async t => {
  const { api, create, env } = fixture(t);
  await assert.rejects(api(req(collection, 'POST', '--bad', { 'Content-Type': 'multipart/form-data; boundary=bad' })), errorStatus(400));
  await assert.rejects(api(req(jobs, 'POST', '{', { 'Content-Type': 'application/json', 'Idempotency-Key': 'a' })), errorStatus(400));
  await assert.rejects(api(req(jobs, 'POST', { title: 'a'.repeat(32769) }, { 'Idempotency-Key': 'a' })), errorStatus(413));
  for (const [blob, status] of [[new Blob(['invalid']), 422], [new Blob([new Uint8Array(2 * 1024 * 1024 + 1)]), 413]]) {
    const form = new FormData();
    form.set('image', blob, 'image.jpg'); form.set('kind', 'garment'); form.set('name', '衣物');
    await assert.rejects(api(req(collection, 'POST', form)), errorStatus(status));
  }
  delete env.MAGPIE_API_KEY;
  await assert.rejects(create({ avatarId: 'a', garmentId: 'g', title: 't', scene: 's', pose: 'p', tags: [] }), errorStatus(503));
});

test('相同幂等键的并发和重放只占一份限额，不同请求或越权素材被拒绝', async t => {
  const { env, create, input, sent, read, api } = fixture(t);
  env.ACTIVE_JOB_LIMIT = '1';
  const payload = await input();
  await assert.rejects(create(payload, 'k', 'bob'), errorStatus(404));
  const same = await Promise.all([create(payload), create(payload), create(payload)]);
  const receipts = await Promise.all(same.map(response => response.json()));
  assert.deepEqual(receipts, Array(3).fill(receipts[0]));
  assert.deepEqual(sent, [{ jobId: receipts[0].jobId }]);
  await assert.rejects(create({ ...payload, title: '其他标题' }), errorStatus(409));
  await assert.rejects(create(payload, 'second'), errorStatus(429));
  await assert.rejects(api(req(`${collection}/${payload.avatarId}`, 'DELETE')), errorStatus(409));
  assert.deepEqual((await read(jobs, 'bob')).items, []);
  await assert.rejects(api(req(`${jobs}/${receipts[0].jobId}`, 'DELETE'), 'bob'), errorStatus(404));
  await api(req(`${jobs}/${receipts[0].jobId}`, 'DELETE'));
  assert.equal((await (await create(payload)).json()).status, 'cancelled');
  env.MINUTE_JOB_LIMIT = '1';
  await assert.rejects(create(payload, 'second'), errorStatus(429));
  env.MINUTE_JOB_LIMIT = '5'; env.DAILY_JOB_LIMIT = '1';
  await assert.rejects(create(payload, 'second'), errorStatus(429));
  assert.equal((await api(req(`${collection}/${payload.avatarId}`, 'DELETE'))).status, 204);
});

test('0003 将已有的排队及已完成任务标记为首版提示词', t => {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  const migrate = file => db.exec(readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8'));
  migrate('0001_business.sql');
  migrate('0002_presets.sql');
  const insert = db.prepare(`INSERT INTO generation_jobs
    (id,owner,idempotency_key,request_json,avatar_id,garment_id,avatar_key,garment_key,provider,model,result_key,outfit_id,status,created_at)
    VALUES (?,'alice',?,'{}','a','g','a.jpg','g.jpg','magpie','old-model',?,?,?,0)`);
  for (const status of ['queued', 'succeeded']) insert.run(status, status, status, status, status);
  migrate('0003_job_prompt_version.sql');
  assert.deepEqual(db.prepare('SELECT status,prompt_version FROM generation_jobs ORDER BY status').all().map(row => [row.status,row.prompt_version]),
    [['queued', 'wardrobe-v1'], ['succeeded', 'wardrobe-v1']]);
});

test('任务保存适配器的实际模板版本；排队期间版本或模型变化则在计费前结束', async t => {
  const { env, input, deliver, read } = fixture(t);
  const payload = await input();
  const adapter = { id: 'magpie', model: 'test-model', promptVersion: 'custom-template-7' };
  const create = async key => (await handleJobs(req(jobs, 'POST', payload, { 'Idempotency-Key': key }), env, 'alice', null, () => adapter)).json();
  const generate = async () => { calls++; return sample; };
  let calls = 0;
  for (const [key, change] of [['template-change', { promptVersion: 'custom-template-8' }], ['model-change', { ...adapter, model: 'next-model' }]]) {
    const { jobId } = await create(key);
    assert.equal(env.DB.raw.prepare('SELECT prompt_version FROM generation_jobs WHERE id=?').get(jobId).prompt_version, adapter.promptVersion);
    assert.equal(await deliver(jobId, generate, undefined, change), 'ack');
    assert.equal(await deliver(jobId, generate, undefined, adapter), 'ack');
    const job = (await read(jobs)).items.find(row => row.id === jobId);
    assert.equal(job.status, 'failed'); assert.match(job.error, /版本已变更/);
  }
  assert.equal(calls, 0);
  const { jobId } = await create('matching-template');
  assert.equal(await deliver(jobId, generate, undefined, adapter), 'ack');
  assert.equal(calls, 1); assert.equal((await read(outfits)).items.length, 1);
});

test('并行和迟到的 Queue 消息只调用一次模型，规范化输出后只保存一件私有作品', async t => {
  const { input, create, read, api, deliver } = fixture(t);
  const payload = await input();
  const { jobId } = await (await create(payload)).json();
  let calls = 0, normalized = 0;
  const gateModel = gate();
  async function generate({ avatar, garment, scene, pose, jobId: actualId }) {
    calls++;
    assert.equal(actualId, jobId); assert.equal(scene, payload.scene); assert.equal(pose, payload.pose);
    assert.ok(avatar instanceof Blob && garment instanceof Blob);
    await gateModel.pause();
    return new Blob(['model output']);
  }
  async function normalize(blob) { normalized++; assert.equal(await blob.text(), 'model output'); return sample; }
  const first = deliver(jobId, generate, normalize);
  await gateModel.entered;
  assert.equal(await deliver(jobId, generate, normalize), 'ack');
  gateModel.release();
  assert.equal(await first, 'ack');
  assert.equal(await deliver(jobId, generate, normalize), 'ack');
  assert.equal(calls, 1); assert.equal(normalized, 1);
  const [outfit] = (await read(outfits)).items;
  assert.equal(outfit.published, false); assert.equal(outfit.title, payload.title);
  assert.deepEqual((await read('/api/showcase', null)).items, []);
  const { items: [job] } = await read(jobs);
  assert.equal(job.outfitId, outfit.id); assert.equal(job.status, 'succeeded'); assert.equal(job.error, null);
  await api(req(`${outfits}/${outfit.id}`, 'DELETE'));
  await deliver(jobId, generate, normalize);
  assert.deepEqual((await read(outfits)).items, []);
});

test('失败或上游超时只记一次调用，记录可读错误；运行中的取消阻止作品落库', async t => {
  const { create, input, deliver, api, read } = fixture(t);
  const payload = await input();
  const failed = await (await create(payload, 'timeout')).json();
  let calls = 0;
  const timeout = async () => { calls++; throw Error('private provider token'); };
  await deliver(failed.jobId, timeout); await deliver(failed.jobId, timeout);
  assert.equal(calls, 1);
  const [job] = (await read(jobs)).items;
  assert.equal(job.status, 'failed'); assert.ok(job.error); assert.doesNotMatch(job.error, /token/);
  const cancelled = await (await create(payload, 'cancel')).json();
  const gateModel = gate();
  const run = deliver(cancelled.jobId, async () => { await gateModel.pause(); return sample; });
  await gateModel.entered; await api(req(`${jobs}/${cancelled.jobId}`, 'DELETE')); gateModel.release();
  await run;
  assert.deepEqual((await read(outfits)).items, []);
  assert.equal((await read(jobs)).items.find(j => j.id === cancelled.jobId).status, 'cancelled');
});

test('丢失队列发送与 R2 写入确认后重投恢复，保留唯一作品和模型调用', async t => {
  const { env, create, input, read, deliver, sent } = fixture(t);
  const send = env.JOBS.send;
  env.JOBS.send = async () => { throw Error('transient queue error'); };
  const { jobId } = await (await create(await input())).json();
  assert.deepEqual(sent, []);
  env.JOBS.send = send;
  env.DB.raw.prepare('UPDATE generation_jobs SET dispatch_after=0 WHERE id=?').run(jobId);
  await maintain(env);
  assert.deepEqual(sent, [{ jobId }]);
  let calls = 0;
  const generate = async () => { calls++; return sample; };
  const store = env.PRIVATE_IMAGES.put.bind(env.PRIVATE_IMAGES);
  env.PRIVATE_IMAGES.put = async (...args) => { await store(...args); throw Error('lost write ack'); };
  assert.equal(await deliver(jobId, generate), 'retry');
  assert.equal((await read(jobs)).items[0].status, 'running');
  assert.equal(await deliver(jobId, generate), 'ack');
  assert.equal(calls, 1); assert.equal((await read(outfits)).items.length, 1);
  assert.equal((await read(jobs)).items[0].status, 'succeeded');
});

test('R2 无结果时过期的运行任务停止，迟到消息不重启模型', async t => {
  const { env, create, input, deliver, read } = fixture(t);
  const { jobId } = await (await create(await input())).json();
  env.DB.raw.prepare("UPDATE generation_jobs SET status='running',started_at=0 WHERE id=?").run(jobId);
  await maintain(env);
  let calls = 0; await deliver(jobId, () => { calls++; throw Error(); });
  assert.equal(calls, 0); assert.equal((await read(jobs)).items[0].status, 'failed');
});

test('公开字段白名单、双条件精确筛选与撤回，撤回后清理失败也不能取图', async t => {
  const { api, env, read, generated } = fixture(t);
  const outfit = await generated();
  const path = `${outfits}/${outfit.id}`;
  const publicPath = `/api/showcase/${outfit.id}/image`;
  for (const request of [req(path + '/image'), req(path, 'PATCH', { published: true }), req(path, 'DELETE')]) {
    await assert.rejects(api(request, 'bob'), errorStatus(404));
  }
  assert.deepEqual((await read(outfits, 'bob')).items, []);
  await api(req(path, 'PATCH', { title: '花园针织', tags: ['日常', '针织'] }));
  await api(req(path, 'PATCH', { published: true }));
  const expected = { id: outfit.id, title: '花园针织', tags: ['日常', '针织'], scene: '公园', imageUrl: publicPath };
  assert.deepEqual((await read('/api/showcase?scene=公园&tag=针织', null)).items, [expected]);
  assert.deepEqual((await read('/api/showcase?tag=针', null)).items, []);
  assert.deepEqual((await read('/api/showcase?scene=海滩&tag=针织', null)).items, []);
  assert.equal((await api(req(publicPath), null)).headers.get('Cache-Control'), 'no-store');
  const del = env.PUBLIC_IMAGES.delete.bind(env.PUBLIC_IMAGES);
  env.PUBLIC_IMAGES.delete = async () => { throw Error('delete unavailable'); };
  await api(req(path, 'PATCH', { published: false }));
  assert.equal(env.PUBLIC_IMAGES.objects.size, 1);
  await assert.rejects(api(req(publicPath), null), errorStatus(404));
  env.PUBLIC_IMAGES.delete = del; await maintain(env);
  assert.equal(env.PUBLIC_IMAGES.objects.size, 0);
  assert.equal((await api(req(path + '/image'))).status, 200);
});

test('交错发布、撤回及再次发布各使用独立 R2 键，过时写入无法复活或覆盖', async t => {
  const { api, env, read, generated } = fixture(t);
  const outfit = await generated();
  const path = `${outfits}/${outfit.id}`;
  const publish = value => api(req(path, 'PATCH', { published: value }));
  const put = env.PUBLIC_IMAGES.put.bind(env.PUBLIC_IMAGES);
  const write = gate();
  env.PUBLIC_IMAGES.put = async (...args) => { await write.pause(); await put(...args); };
  const late = publish(true);
  await write.entered;
  await publish(false);
  assert.deepEqual((await read('/api/showcase')).items, []);
  env.PUBLIC_IMAGES.put = put;
  await publish(true);
  write.release();
  await assert.rejects(late, errorStatus(409));
  assert.equal(env.PUBLIC_IMAGES.objects.size, 1);
  assert.equal((await api(req(`/api/showcase/${outfit.id}/image`), null)).status, 200);
});

test('完成任务时 D1 第二个写入失败，两条写入回滚，可从已存结果恢复', async t => {
  const { env, input, create, read, deliver } = fixture(t);
  const { jobId } = await (await create(await input())).json();
  env.DB.raw.exec(`CREATE TRIGGER simulated_failure BEFORE UPDATE OF status ON generation_jobs
    WHEN new.status='succeeded' BEGIN SELECT RAISE(ABORT,'test rollback'); END`);
  let calls = 0;
  const generate = async () => { calls++; return sample; };
  assert.equal(await deliver(jobId, generate), 'retry');
  assert.deepEqual((await read(outfits)).items, []);
  assert.equal((await read(jobs)).items[0].status, 'running');
  env.DB.raw.exec('DROP TRIGGER simulated_failure');
  assert.equal(await deliver(jobId, generate), 'ack');
  assert.equal(calls, 1); assert.equal((await read(outfits)).items.length, 1);
});

test('生成前 R2 临时失败可以重投，持续失败有终止状态', async t => {
  const { env, input, create, read, deliver } = fixture(t);
  const payload = await input();
  const { jobId } = await (await create(payload)).json();
  const get = env.PRIVATE_IMAGES.get.bind(env.PRIVATE_IMAGES);
  env.PRIVATE_IMAGES.get = async () => { throw Error('temporary read failure'); };
  let calls = 0;
  const generate = async () => { calls++; return sample; };
  assert.equal(await deliver(jobId, generate), 'retry');
  env.PRIVATE_IMAGES.get = get;
  assert.equal(await deliver(jobId, generate), 'ack');
  assert.equal(calls, 1);
  const second = (await (await create(payload, 'persistent-error')).json()).jobId;
  env.PRIVATE_IMAGES.get = async () => { throw Error('persistent read failure'); };
  for (let i = 0; i < 3; i++) await deliver(second, generate);
  assert.equal(await deliver(second, generate), 'ack');
  assert.equal(calls, 1); assert.equal((await read(jobs)).items.find(j => j.id === second).status, 'failed');
});

test('上传写入 R2 后若存储确认失败，入口带状态且补偿清除孤立图片', async t => {
  const { env, upload, read } = fixture(t);
  const put = env.PRIVATE_IMAGES.put.bind(env.PRIVATE_IMAGES);
  env.PRIVATE_IMAGES.put = async (...args) => { await put(...args); throw Error('private diagnostic'); };
  await assert.rejects(upload('avatar'), error => error.status === 503 && !error.message.includes('private diagnostic'));
  assert.equal(env.PRIVATE_IMAGES.objects.size, 0);
  assert.deepEqual((await read(collection)).items, []);
});

test('取公开图片时并发撤回，R2 已返回的旧副本也不交付', async t => {
  const { api, env, generated } = fixture(t);
  const outfit = await generated();
  const path = `${outfits}/${outfit.id}`;
  await api(req(path, 'PATCH', { published: true }));
  const get = env.PUBLIC_IMAGES.get.bind(env.PUBLIC_IMAGES), reading = gate();
  env.PUBLIC_IMAGES.get = async key => { const object = await get(key); await reading.pause(); return object; };
  const image = api(req(`/api/showcase/${outfit.id}/image`), null);
  await reading.entered; await api(req(path, 'PATCH', { published: false })); reading.release();
  await assert.rejects(image, errorStatus(404));
});
