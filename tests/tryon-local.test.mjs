import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import jpeg from 'jpeg-js';
import worker from '../worker.mjs';
import { createTryonServer, listenOrReuse } from '../server/tryon-local.mjs';
import { createServer } from 'node:http';
import { imageProvider, generationFailure } from '../server/provider.mjs';

const origin = 'https://chuanda.dpdns.org';
const headers = { Origin: origin, 'X-Vitrine-Tryon': '1' };
const photo = new Blob([jpeg.encode({width: 4, height: 4, data: Buffer.alloc(64, 225), comments: ['private-location']}).data], {type:'image/jpeg'});
function payload() {
  const form = new FormData();
  form.set('avatar', photo, 'me.jpg');
  form.set('garment', photo, 'top.jpg');
  form.set('category', '上装');
  return form;
}
async function start(t, options) {
  const server = createTryonServer(options).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  return (path, init = {}) => fetch(base + path, { headers, ...init });
}

test('launch twice reuses the same companion and detects an unavailable model without generating', async t => {
  let available = true;
  const first = createTryonServer({ ready: async () => available });
  t.after(() => first.close());
  assert.equal(await listenOrReuse(first, 0), 'started');
  const port = first.address().port;
  assert.equal(await listenOrReuse(createTryonServer({}), port), 'running');
  available = false;
  assert.equal(await listenOrReuse(createTryonServer({}), port), 'offline');
  assert.ok(first.listening);
});

test('launch refuses an unrelated listener and leaves it alone', async t => {
  const other = createServer((req, res) => res.end('{"ready":true}')).listen(0, '127.0.0.1');
  await once(other, 'listening');
  t.after(() => other.close());
  await assert.rejects(listenOrReuse(createTryonServer({}), other.address().port), /Unknown listener/);
  assert.ok(other.listening);
});

test('guest route is public, read-only and has a scoped companion exception', async () => {
  const env = { ASSETS: { fetch: async () => new Response('shell') } };
  for (const path of ['/', '/showcase', '/try', '/try/']) {
    const result = await worker.fetch(new Request(origin + path), env);
    assert.equal(await result.text(), 'shell');
    assert.equal(result.headers.get('Content-Security-Policy').includes('127.0.0.1:48763'), path.startsWith('/try'));
  }
  assert.equal((await worker.fetch(new Request(origin + '/try', {method:'POST'}), env)).status, 404);
  assert.equal((await worker.fetch(new Request(origin + '/api/admin/library'), env)).status, 503);
});

test('companion validates origin and requires explicit consent header before generation', async t => {
  let calls = 0;
  const call = await start(t, { generate: async () => { calls++; return photo; } });
  for (const originHeaders of [{}, {Origin:'https://example.com'}, {Origin:origin+'.example.com'}, {Origin:origin}]) {
    const response = await call('/tryon', { method:'POST', headers:originHeaders, body:payload() });
    assert.equal(response.status,403);
    if (originHeaders.Origin !== origin) assert.equal(response.headers.has('Access-Control-Allow-Origin'),false);
  }
  const options = await call('/tryon',{method:'OPTIONS'});
  assert.equal(options.headers.get('Access-Control-Allow-Origin'),origin);
  assert.match(options.headers.get('Access-Control-Allow-Headers'), /X-Vitrine-Tryon/);
  const health = await call('/health');
  assert.deepEqual(await health.json(),{ service:'vitrine-tryon', ready:true });
  assert.equal(calls,0);
});

test('companion rejects untrusted extra fields, oversized uploads and invalid images', async t => {
  let calls = 0;
  const call = await start(t, { generate: async () => { calls++; return photo; } });
  for (const [key, value] of [['category','invalid'], ['prompt','text'], ['avatar',new Blob(['broken'],{type:'image/jpeg'})], ['garment',new Blob([new Uint8Array(2097153)],{type:'image/jpeg'})]]) {
    const body=payload();body.set(key,value);
    assert.equal((await call('/tryon',{method:'POST',body})).status,422);
  }
  assert.equal(calls,0);
});

test('companion strips metadata, returns image only and throttles repeated generation', async t => {
  const call = await start(t, { generate: async ({avatar, garment, category}) => {
    assert.equal(category,'上装');
    for (const input of [avatar,garment]) assert.equal(Buffer.from(await input.arrayBuffer()).includes('private-location'),false);
    return avatar;
  }});
  const result = await call('/tryon',{method:'POST',body:payload()});
  assert.equal(result.status,200);
  assert.equal(result.headers.get('cache-control'),'no-store');
  assert.equal(result.headers.get('content-type'),'image/jpeg');
  assert.equal(jpeg.decode(Buffer.from(await result.arrayBuffer())).width,4);
  assert.equal((await call('/tryon',{method:'POST',body:payload()})).status,429);
});

test('Magpie readiness is non-generating and the try-on prompt preserves the person', async () => {
  const invocations = [];
  const model = imageProvider({LOCAL_STUDIO:'1',MAGPIE_BASE_URL:'http://127.0.0.1:3425',MAGPIE_MODEL:'model'},async (_url, options) => {
    const {id,method,params} = JSON.parse(options.body);
    if (method === 'tools/list') return Response.json({id,result:{tools:[{name:'generate_image'},{name:'generation_result'}]}});
    if (method === 'tools/call') invocations.push(params.arguments);
    return Response.json({id,result:{protocolVersion:'2025-03-26',content:[{type:'image',mimeType:'image/jpeg',data:'YQ=='}]}});
  });
  assert.equal(await model.ready(),true);
  assert.equal(invocations.length,0);
  await model.generate({avatar:photo,garment:photo,tryOnCategory:'连衣裙'});
  assert.equal(invocations.length,1);
  assert.match(invocations[0].prompt,/连衣裙/);
  assert.match(invocations[0].prompt,/身材比例/);
  assert.equal(invocations[0].reference_images.length,2);
});

test('an upstream EOF on a pending local edit is safe to show and never submits another edit', async t => {
  const calls = [];
  const model = imageProvider({LOCAL_STUDIO:'1', MAGPIE_BASE_URL:'http://127.0.0.1:3425', MAGPIE_MODEL:'codex/gpt-image-2'}, async (_url, options) => {
    const {id,method,params} = JSON.parse(options.body);
    if (method !== 'tools/call') return Response.json({id,result:{protocolVersion:'2025-03-26'}});
    calls.push(params);
    if (params.name === 'generate_image') return Response.json({id,result:{_meta:{'usemagpie.ai/pending':'original'}}});
    return Response.json({id,result:{isError:true,content:[{type:'text',text:'no image: Post "https://private.example/secret": EOF'}]}});
  });
  const call = await start(t,{generate: ({avatar,garment,category}) => model.generate({avatar,garment,tryOnCategory:category})});
  const response = await call('/tryon',{method:'POST',body:payload()});
  assert.equal(response.status,502);
  const body = await response.json();
  assert.equal(body.code,'upstream_disconnected');
  assert.match(body.error,/连接中断/);
  assert.doesNotMatch(JSON.stringify(body),/private|secret|额度/);
  assert.deepEqual(calls.map(call=>call.name),['generate_image','generation_result']);
  assert.equal(calls[0].arguments.n,1);
  assert.equal(calls[0].arguments.quality,'low');
  assert.equal(calls[0].arguments.size,'3:4');
  assert.equal(calls[1].arguments.id,'original');
});

test('diagnostics distinguish a dropped connection from timeouts, throttling and access failures', () => {
  for (const [reason,code] of [[new Error('fetch failed'),'upstream_disconnected'],[new DOMException('expired','TimeoutError'),'timeout'],['rate_limit_exceeded','limited'],[401,'authorization'],['unrecognized private details','generation_failed']]) {
    const failure = generationFailure(reason);
    assert.equal(failure.code,code);
    assert.equal(generationFailure(failure),failure);
    assert.doesNotMatch(failure.message,/private/);
  }
});
