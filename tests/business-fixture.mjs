import { DatabaseSync } from 'node:sqlite';
import { readdirSync, readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { handleBusiness } from '../server/business.mjs';
import { consume } from '../server/business-jobs.mjs';
import { normalizeImage } from '../server/images.mjs';
import { imageProvider } from '../server/provider.mjs';

// Exercise the actual migrations and SQL, including conditional updates, JSON
// functions and transaction rollback. Only the Cloudflare binding I/O is adapted.
class MemoryD1 {
  constructor() {
    this.raw = new DatabaseSync(':memory:');
    const migrations = new URL('../migrations/', import.meta.url);
    for (const file of readdirSync(migrations).filter(f => f.endsWith('.sql')).sort()) {
      this.raw.exec(readFileSync(new URL(file, migrations), 'utf8'));
    }
  }
  prepare(sql) {
    const statement = this.raw.prepare(sql);
    return { bind: (...args) => ({
      first: async () => statement.get(...args) ?? null,
      all: async () => ({ results: statement.all(...args) }),
      run: () => ({ meta: { changes: statement.run(...args).changes } }),
    }) };
  }
  async batch(statements) {
    this.raw.exec('BEGIN');
    try {
      const results = statements.map(statement => statement.run());
      this.raw.exec('COMMIT');
      return results;
    } catch (error) { this.raw.exec('ROLLBACK'); throw error; }
  }
}

class MemoryBucket {
  objects = new Map();
  async put(key, value) {
    const bytes = await new Response(value).arrayBuffer();
    this.objects.set(key, new Blob([bytes], { type: 'image/jpeg' }));
  }
  async get(key) {
    const blob = this.objects.get(key);
    return blob ? { body: blob.stream(), blob: async () => blob } : null;
  }
  async head(key) { return this.objects.has(key) ? { key } : null; }
  async delete(keys) { for (const key of [keys].flat()) this.objects.delete(key); }
  async list({ prefix, cursor = '', limit }) {
    const keys = [...this.objects.keys()].filter(key => key.startsWith(prefix) && key > cursor).sort();
    const page = keys.slice(0, limit);
    return { objects: page.map(key => ({ key })), truncated: keys.length > limit, cursor: page.at(-1) };
  }
}

export const sample = new Blob([jpeg.encode({ data: Buffer.from([63, 100, 40, 255]), width: 1, height: 1 }).data], { type: 'image/jpeg' });
export const admin = '/api/admin/';
export const req = (path, method = 'GET', body, headers = {}) => {
  if (body && !(body instanceof FormData) && typeof body !== 'string') {
    headers = { 'Content-Type': 'application/json', ...headers };
    body = JSON.stringify(body);
  }
  return new Request(`https://studio.example${path}`, { method, headers, body });
};

export function fixture(t) {
  const sent = [];
  const env = {
    DB: new MemoryD1(), PRIVATE_IMAGES: new MemoryBucket(), PUBLIC_IMAGES: new MemoryBucket(),
    JOBS: { send: async value => { sent.push(value); } },
    MAGPIE_BASE_URL: 'https://example.invalid', MAGPIE_API_KEY: 'fixture', MAGPIE_MODEL: 'test-model',
  };
  t.after(() => env.DB.raw.close());
  const api = (request, owner = 'alice') => handleBusiness(request, env, owner);
  const read = async (path, owner) => (await api(req(path), owner)).json();
  async function upload(kind, owner = 'alice', source) {
    const form = new FormData();
    form.set('kind', kind); form.set('name', kind); form.set('image', sample, 'sample.jpg');
    if (source !== undefined) form.set('source', source);
    form.set('category', '春'); form.set('color', '绿色'); form.set('season', '春季'); form.set('tags', '日常,春季');
    const response = await api(req(admin + 'library', 'POST', form), owner);
    assert.equal(response.status, 201);
    return response.json();
  }
  const create = (input, key = 'test-key', owner = 'alice') => api(req(admin + 'jobs', 'POST', input, { 'Idempotency-Key': key }), owner);
  const input = async (owner = 'alice') => ({ avatarId: (await upload('avatar', owner)).id, garmentId: (await upload('garment', owner)).id,
    title: '春日', pose: '站立', scene: '公园', tags: ['春季', '针织'] });
  async function deliver(id, generate, normalizer = normalizeImage, adapterChanges = {}) {
    let result;
    const message = { body: { jobId: id }, ack: () => { result = 'ack'; }, retry: () => { result = 'retry'; } };
    await consume({ messages: [message] }, env, () => ({ ...imageProvider(env), ...adapterChanges, generate }), normalizer);
    return result;
  }
  async function generated() {
    const { jobId } = await (await create(await input())).json();
    assert.equal(await deliver(jobId, async () => sample), 'ack');
    return (await read(admin + 'outfits')).items[0];
  }
  return { env, api, read, upload, input, sent, create, deliver, generated };
}

export function gate() {
  let enter, release;
  const entered = new Promise(resolve => { enter = resolve; });
  const blocked = new Promise(resolve => { release = resolve; });
  return { entered, release, async pause() { enter(); await blocked; } };
}
