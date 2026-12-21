export const MiB = 1024 * 1024;
export const IMAGE_PREFIX = 'wardrobe/';
export const STALE_MS = 20 * 60 * 1000;
export const now = () => Date.now();
export const uuid = () => crypto.randomUUID();
export const imageKey = area => `${IMAGE_PREFIX}${area}/${uuid()}.jpg`;
export const query = (db, sql, ...args) => db.prepare(sql).bind(...args);
export const rows = async statement => (await statement.all()).results;
export const changes = result => result.meta.changes;
export const fail = (status, message) => Object.assign(new Error(message), { status });
export const missing = () => fail(404, '资源不存在');
export const wrongMethod = () => fail(405, '请求方法不支持');
export const json = (value, status = 200) => Response.json(value, {
  status, headers: { 'Cache-Control': 'no-store' },
});
export const empty = () => new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store' } });

export function image(object, privateImage) {
  if (!object) throw missing();
  return new Response(object.body, { headers: {
    'Content-Type': 'image/jpeg',
    'Cache-Control': privateImage ? 'private, no-store' : 'no-store',
    'X-Content-Type-Options': 'nosniff',
  } });
}

export async function storeImage(bucket, key, body) {
  await bucket.put(key, body, { httpMetadata: { contentType: 'image/jpeg' } });
}

// Deleting a retired key is always safe. A bounded inventory sweep retries lost
// deletes, including a put that finishes after its request or task was cancelled.
export async function discard(bucket, keys) {
  const retired = keys.filter(Boolean);
  if (!retired.length) return;
  try { await bucket.delete(retired); } catch { /* The scheduled sweep retries. */ }
}

export async function readBody(request, limit) {
  const length = request.headers.get('Content-Length');
  if (length !== null && Number(length) > limit) throw fail(413, '请求体过大');
  if (!request.body) throw fail(400, '请求体为空');
  const reader = request.body.getReader();
  const buffer = new Uint8Array(limit);
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.byteLength > limit) {
        await reader.cancel().catch(() => {});
        throw fail(413, '请求体过大');
      }
      buffer.set(value, size);
      size += value.byteLength;
    }
  } catch (error) {
    throw error.status ? error : fail(400, '请求体不完整');
  } finally { reader.releaseLock(); }
  return buffer.subarray(0, size);
}

export async function jsonBody(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json') {
    throw fail(415, '需要 application/json');
  }
  const bytes = await readBody(request, 32 * 1024);
  try {
    const value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error();
    return value;
  } catch { throw fail(400, '需要有效的 JSON 对象'); }
}

export async function uploadForm(request, maxBytes = 2 * MiB) {
  const type = request.headers.get('Content-Type');
  if (type?.split(';')[0].trim().toLowerCase() !== 'multipart/form-data') throw fail(415, '需要 multipart/form-data');
  const bytes = await readBody(request, maxBytes + 64 * 1024);
  try { return await new Response(bytes, { headers: { 'Content-Type': type } }).formData(); }
  catch { throw fail(400, '上传表单不完整'); }
}

export function text(value, field, max, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > max || (required && !value.trim())) {
    throw fail(400, `字段 ${field} 无效`);
  }
  return value.trim();
}

export function tags(value) {
  if (!Array.isArray(value) || value.length > 20) throw fail(400, '最多可使用 20 个标签');
  return [...new Set(value.map(label => text(label, 'tags', 48, true)))];
}

export function fields(body, allowed) {
  const keys = Object.keys(body);
  if (!keys.length || keys.some(key => !allowed.includes(key))) throw fail(400, '请求字段无效');
  return keys;
}
