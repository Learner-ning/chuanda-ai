import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';
import { normalizeImage } from '../server/images.mjs';
import { verifyAdmin, adminIdentity } from '../server/auth.mjs';
import { imageProvider } from '../server/provider.mjs';
import worker from '../worker.mjs';

const issuer = 'https://test.cloudflareaccess.com';
test('Access checks signature, audience, administrator, expiry and environment', async () => {
  const pair = await generateKeyPair('RS256');
  const sign = (email, aud = 'studio', exp = '1h') => new SignJWT({ email }).setSubject('owner').setProtectedHeader({ alg: 'RS256' }).setIssuer(issuer).setAudience(aud).setExpirationTime(exp).sign(pair.privateKey);
  const verify = token => verifyAdmin(token, pair.publicKey, issuer, 'studio', 'owner@example.test');
  assert.equal(await verify(await sign('OWNER@example.test')), 'owner');
  for (const token of [await sign('guest@example.test'), await sign('owner@example.test', 'wrong'), await sign('owner@example.test', 'studio', 10)]) await assert.rejects(verify(token), { status: 403 });
  await assert.rejects(adminIdentity(new Request('https://example.test/studio'), { LOCAL_STUDIO: '1' }), { status: 503 });
  await assert.rejects(adminIdentity(new Request('https://example.test/studio', { headers: { 'Cf-Access-Authenticated-User-Email': 'owner@example.test' } }), { ACCESS_ISSUER: issuer, ACCESS_AUD: 'studio', ADMIN_EMAIL: 'owner@example.test' }), { status: 401 });
});

test('normalization re-encodes JPEG and PNG, strips JPEG comments, rejects invalid raster', async () => {
  const raster = { width: 2, height: 2, data: Buffer.alloc(16, 255), comments: ['SECRET-METADATA'] };
  const jpegInput = jpeg.encode(raster).data;
  assert.ok(jpegInput.includes('SECRET-METADATA'));
  for (const data of [jpegInput, PNG.sync.write(raster)]) {
    const output = await normalizeImage(new Blob([data]));
    const bytes = Buffer.from(await output.arrayBuffer());
    assert.equal(output.type, 'image/jpeg'); assert.equal(jpeg.decode(bytes).width, 2); assert.equal(bytes.includes('SECRET-METADATA'), false);
  }
  await assert.rejects(normalizeImage(new Blob(['<svg/>'], { type: 'image/jpeg' })), { status: 422 });
});

test('Worker checks identity before serving studio, APIs and private images', async () => {
  const env = { ACCESS_ISSUER: issuer, ACCESS_AUD: 'studio', ADMIN_EMAIL: 'owner@example.test' };
  for (const path of ['/studio', '/api/admin/library', '/api/admin/library/private/image', '/api/admin/outfits/private/image', '/api/admin/presets']) {
    const response = await worker.fetch(new Request(`https://example.test${path}`), env);
    assert.equal(response.status, 401); assert.match(response.headers.get('Cache-Control'), /no-store/);
  }
  const request = new Request('http://127.0.0.1/api/admin/jobs', { method: 'POST', headers: { Origin: 'https://example.test' } });
  const rejected = await worker.fetch(request, { LOCAL_STUDIO: '1' });
  assert.equal(rejected.status, 403);
});
test('Studio without Access configuration stays closed and never reads private data', async () => {
  let touched = false;
  const env = { get DB() { touched = true; throw Error('private data accessed'); }, get PRIVATE_IMAGES() { touched = true; throw Error('private data accessed'); } };
  for (const path of ['/api/admin/library', '/api/admin/jobs', '/api/admin/outfits']) {
    const response = await worker.fetch(new Request(`https://example.test${path}`), env);
    assert.equal(response.status, 503); assert.match(response.headers.get('Cache-Control'), /no-store/);
  }
  assert.equal(touched, false);
  assert.equal((await worker.fetch(new Request('https://example.test/health'), env)).status, 200);
});
test('A studio navigation without access gets the shell, never private data', async () => {
  const env = { ASSETS: { fetch: async () => new Response('<div id="root"></div>', { headers: { 'Content-Type': 'text/html' } }) } };
  const page = await worker.fetch(new Request('https://example.test/studio', { headers: { 'Sec-Fetch-Mode': 'navigate' } }), env);
  assert.equal(page.status, 200); assert.match(page.headers.get('Content-Security-Policy'), /frame-ancestors 'none'/);
  assert.match(page.headers.get('Cache-Control'), /no-store/);
  const api = await worker.fetch(new Request('https://example.test/api/admin/library', { headers: { 'Sec-Fetch-Mode': 'navigate' } }), env);
  assert.equal(api.status, 503);
});

const config = { MAGPIE_BASE_URL: 'https://image.example.test', MAGPIE_MODEL: 'test/model', MAGPIE_API_KEY: 'test-key' };
test('Magpie polls an existing job and returns image bytes with the same negotiated session', async () => {
  const calls = [];
  const transport = async (url, options) => {
    const m = JSON.parse(options.body); calls.push(m); assert.equal(url.pathname, '/mcp/magpie/image');
    assert.equal(options.redirect, 'manual');
    if (m.method === 'initialize') return Response.json({ id: m.id, result: { protocolVersion: '2025-03-26' } }, {headers:{'Mcp-Session-Id':'session'}});
    assert.equal(options.headers['Mcp-Session-Id'], 'session');
    if (!m.id) return new Response(null, { status: 202 });
    const result = m.params.name === 'generate_image' ? { _meta: { 'usemagpie.ai/pending': 'pending-one' } } : { content: [{ type: 'image', mimeType: 'image/jpeg', data: 'YQ==' }] };
    return Response.json({ id: m.id, result });
  };
  const p = imageProvider(config, transport); const ref = new Blob(['a'], { type: 'image/jpeg' });
  assert.equal(await (await p.generate({ avatar: ref, garment: ref, scene: '街头', pose: '侧身' })).text(), 'a');
  assert.deepEqual(calls.slice(2).map(c => c.params.name), ['generate_image', 'generation_result']);
  assert.equal(calls[2].params.arguments.reference_images.length, 2); assert.equal(calls[3].params.arguments.id, 'pending-one');
  assert.throws(() => imageProvider({ ...config, MAGPIE_BASE_URL: 'http://image.example.test' }), { status: 503 });
  // Production stays usable without a generation gateway: the studio must
  // show this clear message instead of leaking an internal error.
  assert.throws(() => imageProvider({}), { status: 503, message: /尚未配置/ });
});
