import { Buffer } from 'node:buffer';

function unavailable(message, status = 503) {
  return Object.assign(new Error(message), { status });
}

// ImageProvider generates one raster from normalized, private reference images.
// Only this adapter knows the Magpie MCP protocol and its async job metadata.
export function imageProvider(env, transport = fetch) {
  const model = env.MAGPIE_MODEL;
  let endpoint;
  try { endpoint = new URL('/mcp/magpie/image', env.MAGPIE_BASE_URL); } catch { /* handled below */ }
  const local = endpoint?.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(endpoint.hostname) && env.LOCAL_STUDIO === '1';
  if (!model || !endpoint || (!local && (endpoint.protocol !== 'https:' || !env.MAGPIE_API_KEY)) || endpoint.username || endpoint.password) {
    throw unavailable('尚未配置 Magpie 图像网关或模型。');
  }
  return {
    id: 'magpie', model, promptVersion: 'wardrobe-v1',
    async generate({ avatar, garment, scene, pose }) {
      const headers = { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' };
      if (env.MAGPIE_API_KEY) headers.Authorization = `Bearer ${env.MAGPIE_API_KEY}`;
      const signal = AbortSignal.timeout(240_000);
      let sequence = 0;
      const rpc = async (method, params, notification = false) => {
        const id = ++sequence;
        const response = await transport(endpoint, { method: 'POST', headers, signal, redirect: 'manual',
          body: JSON.stringify({ jsonrpc: '2.0', ...(notification ? {} : { id }), method, params }) });
        if (!response.ok) throw unavailable(`图像网关返回 HTTP ${response.status}。`, 502);
        if (response.headers.has('Mcp-Session-Id')) headers['Mcp-Session-Id'] = response.headers.get('Mcp-Session-Id');
        if (notification) { await response.body?.cancel(); return; }
        const reply = JSON.parse((await readLimited(response, 12 * 1024 * 1024)).toString('utf8'));
        if (reply.id !== id || reply.error || !reply.result || reply.result.isError) throw unavailable('图像网关未能完成请求，请查看网关任务记录。', 502);
        return reply.result;
      };
      const init = await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {}, clientInfo: { name: 'chuanda-ai', version: '0.1.0' } });
      headers['MCP-Protocol-Version'] = init.protocolVersion;
      await rpc('notifications/initialized', {}, true);
      const images = await Promise.all([avatar, garment].map(async image => `data:image/jpeg;base64,${Buffer.from(await image.arrayBuffer()).toString('base64')}`));
      const prompt = `制作一张穿搭编辑作品。第一张图是人物参考，保留人物形象；第二张是要穿的服装，保留颜色、版型、图案及细节。场景：${scene}。姿势：${pose}。完整展示搭配，不加文字、水印或拼图。`;
      const call = (name, args) => rpc('tools/call', { name, arguments: args });
      let result = await call('generate_image', { model, n: 1, resolution: '1K', size: '1024x1536', reference_images: images, prompt });
      while (typeof result._meta?.['usemagpie.ai/pending'] === 'string') {
        const id = result._meta['usemagpie.ai/pending'];
        result = await call('generation_result', { id });
      }
      const image = result.content?.find(part => part.type === 'image' && ['image/png', 'image/jpeg'].includes(part.mimeType));
      if (image?.data && image.data.length <= 11_184_812) return new Blob([Buffer.from(image.data, 'base64')], { type: image.mimeType });
      const file = result._meta?.['usemagpie.ai/files']?.[0]?.url;
      if (!file) throw unavailable('图像网关未返回可用的 JPEG 或 PNG。', 502);
      const asset = new URL(file, endpoint);
      if (asset.origin !== endpoint.origin || asset.username || asset.password || !asset.pathname.startsWith('/mcp/magpie/image/files/')) throw unavailable('图像网关的结果地址无效。', 502);
      const fetched = await transport(asset, { signal, redirect: 'manual' });
      if (!fetched.ok) throw unavailable('图像网关的结果已失效。', 502);
      return new Blob([await readLimited(fetched, 8 * 1024 * 1024)], { type: fetched.headers.get('Content-Type') || 'application/octet-stream' });
    },
  };
}

async function readLimited(response, limit) {
  if (!response.body) throw unavailable('图像网关响应为空。', 502);
  const reader = response.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) { await reader.cancel(); throw unavailable('图像网关返回内容过大。', 502); }
    chunks.push(value);
  }
  return Buffer.concat(chunks, total);
}
