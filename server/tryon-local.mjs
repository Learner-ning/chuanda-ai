import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { normalizeImage } from './images.mjs';
import { imageProvider } from './provider.mjs';

const host = '127.0.0.1';
const port = 48763;
const origin = 'https://chuanda.dpdns.org';
const imageLimit = 2 * 1024 * 1024;
const maxBody = imageLimit * 2 + 8192;
const categories = new Set(['上装', '下装', '连衣裙']);

async function parseImages(req) {
  if (!/^multipart\/form-data;/i.test(req.headers['content-type'] || '')) throw new Error('form');
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > maxBody) throw new Error('size');
    chunks.push(chunk);
  }
  const form = await new Response(Buffer.concat(chunks), { headers: { 'Content-Type': req.headers['content-type'] } }).formData();
  const category = form.get('category');
  if ([...form.keys()].length !== 3 || !categories.has(category)) throw new Error('category');
  async function photo(field) {
    const image = form.get(field);
    if (!(image instanceof Blob) || image.type !== 'image/jpeg' || !image.size || image.size > imageLimit) throw new Error('image');
    return normalizeImage(image);
  }
  return { avatar: await photo('avatar'), garment: await photo('garment'), category };
}

// The web app never receives gateway credentials, chooses a model or supplies a prompt.
export function createTryonServer({ generate, ready = async () => true, allowedOrigin = origin }) {
  let busy = false;
  let last = 0;
  const server = createServer({ requestTimeout: 30000, headersTimeout: 10000 }, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const json = (status, body) => res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(body));
    if (req.headers.host !== `${host}:${server.address()?.port}` || req.headers.origin !== allowedOrigin) return json(403, { error: '仅允许橱窗吧试衣间访问。' });
    res.setHeader('Access-Control-Allow-Origin', allowedOrigin);
    res.setHeader('Vary', 'Origin');
    const health = req.url === '/health';
    if (!health && req.url !== '/tryon') return json(404, { error: '未知请求。' });
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': health ? 'GET' : 'POST', 'Access-Control-Allow-Headers': 'Content-Type, X-Vitrine-Tryon', 'Access-Control-Allow-Private-Network': 'true' });
      return res.end();
    }
    if (health && req.method === 'GET') {
      let available = false;
      try { available = await ready(); } catch { /* Never echo gateway details. */ }
      return json(200, { service: 'vitrine-tryon', ready: available });
    }
    if (health || req.method !== 'POST') return json(405, { error: '请求方式不支持。' });
    if (req.headers['x-vitrine-tryon'] !== '1') return json(403, { error: '请从试衣间确认生成。' });
    if (Number(req.headers['content-length']) > maxBody) return json(413, { error: '图片太大，请缩小后再试。' });
    if (busy || Date.now() - last < 10000) return json(429, { error: '正在试穿或刚刚提交过，请稍后再试。' });
    busy = true;
    try {
      let input;
      try { input = await parseImages(req); } catch { return json(422, { error: '请提供一张人物照、一张衣服图和有效品类。' }); }
      if (res.destroyed) return;
      last = Date.now();
      const output = await generate(input);
      if (!['image/jpeg','image/png'].includes(output.type) || !output.size || output.size > 8 * 1024 * 1024) throw new Error('invalid result');
      const bytes = Buffer.from(await output.arrayBuffer());
      res.writeHead(200, { 'Content-Type': output.type, 'Content-Length': bytes.length });
      res.end(bytes);
    } catch {
      json(502, { error: '生成未完成，请先检查 Magpie 的任务记录和模型额度。' });
    } finally { busy = false; }
  });
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const config = { MAGPIE_BASE_URL: 'http://127.0.0.1:3425', MAGPIE_MODEL: 'codex/gpt-image-2', LOCAL_STUDIO: '1' };
  try {
    const vars = parseEnv(readFileSync(new URL('../.dev.vars', import.meta.url), 'utf8'));
    for (const key of ['MAGPIE_BASE_URL', 'MAGPIE_MODEL', 'MAGPIE_API_KEY']) if (vars[key]) config[key] = vars[key];
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (!['127.0.0.1','localhost'].includes(new URL(config.MAGPIE_BASE_URL).hostname)) throw new Error('试衣服务仅连接本机 Magpie。');
  const provider = imageProvider(config);
  const server = createTryonServer({ ready: () => provider.ready(), generate: ({ avatar, garment, category }) => provider.generate({ avatar, garment, tryOnCategory: category }) });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? '试衣端口已占用。如果服务已开启，请回到网页检查连接。' : '本机试衣服务启动失败。');
    process.exitCode = 1;
  });
  server.listen(port, host, () => console.log(`本机试衣服务已启动。请打开 ${origin}/try ，保持本窗口运行。按 Ctrl+C 关闭。`));
}
