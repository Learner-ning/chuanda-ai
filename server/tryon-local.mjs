import { createServer } from 'node:http';
import { once } from 'node:events';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { pathToFileURL } from 'node:url';
import { normalizeImage } from './images.mjs';
import { imageProvider, generationFailure } from './provider.mjs';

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
    } catch (error) {
      const failure = generationFailure(error);
      console.warn(`[tryon] ${failure.code} ${Date.now() - last}ms`);
      json(502, { code: failure.code, error: failure.message });
    } finally { busy = false; }
  });
  return server;
}

export async function listenOrReuse(server, listenPort = port) {
  try {
    server.listen(listenPort, host);
    await once(server, 'listening');
    return 'started';
  } catch (error) {
    if (error.code !== 'EADDRINUSE') throw error;
  }
  // Another process may own the port. Never stop it or send it a photo.
  const response = await fetch(`http://${host}:${listenPort}/health`, {
    headers: { Origin: origin }, redirect: 'error', signal: AbortSignal.timeout(6500),
  });
  const status = response.ok && await response.json();
  if (status.service !== 'vitrine-tryon' || typeof status.ready !== 'boolean') {
    throw new Error('Unknown listener');
  }
  return status.ready ? 'running' : 'offline';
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
  try {
    const state = await listenOrReuse(server);
    const page = `${origin}/try`;
    if (state === 'started') console.log('试衣服务已启动。请保持此窗口开启，按 Ctrl+C 停止。');
    else console.log('已找到正在运行的试衣服务，可以直接使用。');
    if (state === 'offline') console.warn('请先开启 Magpie，再回到试衣间重新连接。');
    console.log(`试衣间 ${page}`);
    if (process.argv.includes('--open') && process.platform === 'win32') {
      const opened = spawnSync('cmd.exe', ['/d', '/c', 'start', page], { stdio: 'inherit', windowsHide: true });
      if (opened.status !== 0) {
        console.error(`无法自动打开浏览器，请手动访问 ${page}`);
        process.exitCode = 1;
      }
    }
  } catch {
    console.error(`未能在本机端口 ${port} 启动或识别试衣服务。请检查端口占用，其他程序没有被关闭。`);
    process.exitCode = 1;
  }
}
