import { test } from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { fixture, req, sample } from './business-fixture.mjs';
import { tryOn } from '../server/tryon.mjs';
import { maintain } from '../server/business-maintenance.mjs';
import worker from '../worker.mjs';

const endpoint = '/api/tryon', archive = '/api/admin/tryon';
const code = '测试口令';
const mock = { 'X-Tryon-Passcode': encodeURIComponent(code), 'X-Tryon-Mode': 'mock' };
const live = { ...mock, 'X-Tryon-Mode': 'live' };
const photo = Buffer.from(await sample.arrayBuffer());
const generated = cost => Response.json({ data: [{ b64_json: photo.toString('base64') }], usage: { cost } });
function form(kinds = ['上装']) {
  const data = new FormData();
  data.set('avatar', sample, 'a.jpg');
  for (const kind of kinds) {
    data.append('garment', sample, 'b.jpg');
    data.append('category', kind);
  }
  return data;
}
const post = (data = form(), headers = mock) => req(endpoint, 'POST', data, headers);
function setup(t) {
  const { env } = fixture(t);
  env.TRYON_PASSCODE = code;
  env.OPENROUTER_API_KEY = 'test-only';
  return env;
}

test('未配置口令、跨站、错误口令和付费模式变更都不会开始生成', async t => {
  const env = setup(t);
  const call = request => worker.fetch(request, env);
  assert.deepEqual(await (await call(req(endpoint))).json(), { mode: 'mock', configured: true });
  for (const headers of [{}, { ...mock, 'X-Tryon-Passcode': '%' }, { ...mock, 'X-Tryon-Passcode': 'wrong' }]) {
    assert.equal((await call(post(form(), headers))).status, 401);
  }
  assert.equal((await call(post(form(), { ...mock, Origin: 'https://other.example' }))).status, 403);
  env.TRYON_MODE = 'live';
  assert.equal((await call(post())).status, 409);
  delete env.OPENROUTER_API_KEY;
  assert.equal((await call(post(form(), live))).status, 503);
  delete env.TRYON_PASSCODE;
  assert.equal((await call(post())).status, 503);
  assert.equal(env.DB.raw.prepare('SELECT count(*) AS n FROM tryon_attempts').get().n, 0);
});

test('模拟支持三件、模型切换，既不请求上游也不在桶中存原图', async t => {
  const env = setup(t);
  const data = form(['上装','下装','鞋子']); data.set('model','quality');
  let calls = 0;
  const result = await tryOn(post(data), env, () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(result.headers.get('X-Tryon-Mode'), 'mock');
  assert.equal(result.headers.get('X-Tryon-Model'), 'google/gemini-nano-banana-3');
  assert.equal(result.headers.get('X-Tryon-Cost-Usd'), '0');
  assert.deepEqual(Buffer.from(await result.arrayBuffer()), photo);
  assert.equal(env.PRIVATE_IMAGES.objects.size + env.PUBLIC_IMAGES.objects.size, 0);
});

test('拒绝超长、伪造、数量或品类不合规的图片与自定义模型、提示词', async t => {
  const env = setup(t);
  const large = jpeg.encode({ width: 1537, height: 1, data: Buffer.alloc(1537 * 4) });
  for (const data of [form([]), form(['下装','上装','鞋子','连衣裙']), form(['未知']),
    ...[['model','constructor'], ['prompt','custom'], ['avatar',new Blob(['bad'], { type: 'image/jpeg' })],
      ['garment', new Blob([large.data], {type:'image/jpeg'})]].map(([key, value]) => { const data = form(); data.set(key, value); return data; })]) {
    assert.ok([400,422].includes((await worker.fetch(post(data),env)).status));
  }
  assert.equal(env.DB.raw.prepare('SELECT count(*) AS n FROM tryon_attempts').get().n, 0);
});

test('并发请求以北京时间为界原子占用 30 个名额，超额不再发图', async t => {
  const env = setup(t);
  const results = await Promise.all(Array.from({length: 33}, () => worker.fetch(post(), env)));
  assert.equal(results.filter(r => r.status === 200).length, 30);
  assert.equal(results.filter(r => r.status === 429).length, 3);
  const day = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
  assert.equal(env.DB.raw.prepare('SELECT count(*) AS n FROM tryon_attempts WHERE day=?').get(day).n, 30);
  env.DB.raw.exec("UPDATE tryon_attempts SET day='2000-01-01'");
  assert.equal((await worker.fetch(post(), env)).status, 200);
});

test('替身上游验证图片顺序和单次重试，云端结果只供已验证的站主查看、删除', async t => {
  const env = setup(t); env.TRYON_MODE = 'live';
  let calls = 0;
  const result = await tryOn(post(form(['上装','下装','鞋子']), live), env, async (url, options) => {
    assert.equal(url, 'https://openrouter.ai/api/v1/images');
    assert.equal(options.redirect, 'manual');
    assert.equal(options.headers.Authorization, 'Bearer test-only');
    assert.ok(options.signal instanceof AbortSignal);
    const data = JSON.parse(options.body);
    assert.equal(data.model, 'bytedance-seed/seedream-5-5');
    assert.equal(data.input_references.length, 4);
    assert.equal(data.n, 1); assert.equal(data.resolution, '1K');
    assert.match(data.prompt, /图2的上装、图3的下装、图4的鞋子/);
    assert.equal(data.input_references[0].image_url.url, `data:image/jpeg;base64,${photo.toString('base64')}`);
    return ++calls === 1 ? new Response(null, {status:503}) : generated(0.051);
  });
  assert.equal(calls, 2);
  assert.equal(result.headers.get('X-Tryon-Cost-Usd'), '0.051');
  assert.deepEqual(env.DB.raw.prepare('SELECT status FROM tryon_attempts ORDER BY rowid').all().map(r => r.status), ['failed','succeeded']);
  await maintain(env);
  assert.equal(env.PRIVATE_IMAGES.objects.size, 1);
  assert.equal(env.PUBLIC_IMAGES.objects.size, 0);
  assert.deepEqual(await (await worker.fetch(req('/api/showcase'), env)).json(), { items: [] });
  const asOwner = (path, method) => worker.fetch(new Request('http://127.0.0.1' + path, {method}), {...env, LOCAL_STUDIO:'1'});
  const { items } = await (await asOwner(archive)).json();
  assert.equal(items.length, 1);
  const path = archive + '/' + items[0].id;
  Object.assign(env, { ACCESS_ISSUER:'https://test.cloudflareaccess.com', ACCESS_AUD:'test', ADMIN_EMAIL:'owner@example.test' });
  for (const url of [archive, path, archive + '?view=history']) assert.equal((await worker.fetch(req(url, 'GET', undefined, live), env)).status, 401);
  const history = await (await asOwner(archive + '?view=history')).json();
  assert.deepEqual(history.items.map(row => row.status).sort(), ['failed','succeeded']);
  assert.doesNotMatch(JSON.stringify(history), /test-only|wardrobe\/|测试口令/);
  assert.deepEqual(Buffer.from(await (await asOwner(path)).arrayBuffer()), photo);
  assert.equal((await asOwner(path,'DELETE')).status, 204);
  assert.equal((await asOwner(path)).status, 404);
  assert.equal(env.PRIVATE_IMAGES.objects.size, 0);
  assert.equal(env.DB.raw.prepare('SELECT sum(cost_usd) AS usd FROM tryon_attempts').get().usd, 0.051);
});

test('上游拒绝、超时或结果异常时避免重复收费，不透传敏感错误', async t => {
  const env = setup(t); env.TRYON_MODE = 'live';
  for (const [reply, expected, status] of [
    [() => new Response(null, {status: 307, headers: {Location:'https://example.invalid'}}), 1, 502],
    [() => new Response('secret', {status: 401}), 1, 502],
    [() => new Response('secret', {status: 503}), 2, 502],
    [() => new Response('secret', {status: 504}), 1, 504],
    [() => { throw new DOMException('secret', 'TimeoutError'); }, 1, 504],
    [() => Response.json({data:[{url:'https://example.invalid'}]}), 1, 502],
  ]) {
    let count = 0;
    await assert.rejects(tryOn(post(form(), live), env, async () => { count++; return reply(); }), err => err.status === status && !err.message.includes('secret'));
    assert.equal(count, expected);
  }
  const response = await tryOn(post(form(), live), env, async () => generated());
  assert.equal(response.headers.get('X-Tryon-Cost-Usd'), '0.036');
});
