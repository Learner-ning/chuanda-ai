import { adminIdentity } from './server/auth.mjs';
import { consumeJobs, handleBusiness, maintain } from './server/business.mjs';
import { presets } from './server/presets.mjs';
import { tryOn, tryOnArchive } from './server/tryon.mjs';

const csp = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; connect-src 'self'; font-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

function secure(request, response) {
  const result = new Response(response.body, response);
  result.headers.set('X-Content-Type-Options', 'nosniff');
  result.headers.set('Referrer-Policy', 'same-origin');
  result.headers.set('X-Frame-Options', 'DENY');
  if (!new URL(request.url).pathname.startsWith('/assets/')) result.headers.set('Cache-Control', 'private, no-store');
  result.headers.set('Content-Security-Policy', csp);
  return result;
}

function jsonError(message, status) {
  return Response.json({ error: message }, { status });
}

async function route(request, env) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (path === '/health' && request.method === 'GET') return Response.json({ status: 'ok' });
  try {
    return await dispatch(request, env, url);
  } catch (error) {
    const status = Number.isInteger(error.status) && error.status >= 400 && error.status <= 599 ? error.status : 500;
    if (status === 500) console.error('request failed', request.method, path.split('/').slice(0, 4).join('/'), error.name);
    return jsonError(status === 500 ? '服务暂时不可用，请稍后重试。' : error.message, status);
  }
}

async function dispatch(request, env, url) {
  const { pathname: path } = url;
  if (path === '/api/tryon') return tryOn(request, env);
  const admin = /^\/api\/admin(?:\/|$)/.test(path);
  const studio = /^\/studio(?:\/|$)/.test(path);
  let owner = null;
  if (admin || studio) {
    try { owner = await adminIdentity(request, env); }
    catch (error) {
      const status = Number.isInteger(error.status) ? error.status : 403;
      // A browser opening the studio still gets the safe shell; access and
      // signatures are checked again before any private image or data loads.
      return studio && !admin && request.method === 'GET' && request.headers.get('Sec-Fetch-Mode') === 'navigate'
        ? env.ASSETS.fetch(request)
        : jsonError(error.message, status);
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      const origin = request.headers.get('Origin');
      if ((origin && origin !== url.origin) || request.headers.get('Sec-Fetch-Site') === 'cross-site') return jsonError('请从工作室页面提交。', 403);
    }
  }
  if (admin) {
    const archive = /^\/api\/admin\/tryon(?:\/([a-f0-9-]{36}))?$/.exec(path);
    if (archive) return tryOnArchive(request, env, archive[1]);
    const match = /^\/api\/admin\/presets(?:\/([^/]+))?$/.exec(path);
    if (match) return presets(request, env.DB, owner, match[1]);
  }
  if (path.startsWith('/api/')) return handleBusiness(request, env, owner);
  if ((path === '/' || /^\/(showcase|try)\/?$/.test(path) || studio || path.startsWith('/assets/') || path === '/favicon.svg') && ['GET', 'HEAD'].includes(request.method)) {
    return env.ASSETS.fetch(request);
  }
  return new Response(null, { status: 404 });
}

export default {
  async fetch(request, env) {
    return secure(request, await route(request, env));
  },
  queue: consumeJobs,
  scheduled(_event, env, ctx) { ctx.waitUntil(maintain(env)); },
};
