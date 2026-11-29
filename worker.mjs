import { adminIdentity } from './server/auth.mjs';
import { consumeJobs, handleBusiness, maintain } from './server/business.mjs';
import { presets } from './server/presets.mjs';

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/health' && request.method === 'GET') return Response.json({ status: 'ok' });
  const admin = /^\/api\/admin(?:\/|$)/.test(path);
  const studio = /^\/studio(?:\/|$)/.test(path);
  let owner = null;
  if (admin || studio) {
    owner = await adminIdentity(request, env);
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') {
        return Response.json({ error: '请从工作室页面提交。' }, { status: 403 });
      }
    }
  }
  if (admin) {
    const match = /^\/api\/admin\/presets(?:\/([^/]+))?$/.exec(path);
    if (match) return presets(request, env.DB, owner, match[1]);
  }
  if (path.startsWith('/api/')) return handleBusiness(request, env, owner);
  if ((path === '/' || studio || path.startsWith('/assets/') || path === '/favicon.svg') && ['GET', 'HEAD'].includes(request.method)) {
    return env.ASSETS.fetch(request);
  }
  return new Response(null, { status: 404 });
}

export default {
  async fetch(request, env) {
    let response;
    try { response = await route(request, env); }
    catch (error) {
      const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
      response = Response.json({ error: status === 500 ? '服务暂时不可用，请稍后重试。' : error.message }, { status });
      if (status === 500) console.error('request failed', request.method, new URL(request.url).pathname.split('/').slice(0, 4).join('/'), error.name);
    }
    const result = new Response(response.body, response);
    result.headers.set('X-Content-Type-Options', 'nosniff');
    result.headers.set('Referrer-Policy', 'same-origin');
    result.headers.set('X-Frame-Options', 'DENY');
    if (!new URL(request.url).pathname.startsWith('/assets/')) result.headers.set('Cache-Control', 'private, no-store');
    result.headers.set('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    return result;
  },
  queue: consumeJobs,
  scheduled(_event, env, ctx) { ctx.waitUntil(maintain(env)); },
};
