import { createRemoteJWKSet, jwtVerify } from 'jose';

const issuers = new Map();
const denied = (message, status = 403) => Object.assign(new Error(message), { status });

export async function adminIdentity(request, env) {
  const url = new URL(request.url);
  // The local switch is only passed by npm run dev, which binds to 127.0.0.1.
  // A remote HTTPS request must still present Cloudflare Access.
  if (String(env.LOCAL_STUDIO) === '1' && url.protocol === 'http:') {
    return 'local-development';
  }
  const issuer = env.ACCESS_ISSUER?.replace(/\/$/, '');
  if (!/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(issuer || '') || !env.ACCESS_AUD || !env.ADMIN_EMAIL) {
    throw denied('工作室尚未配置管理员登录。', 503);
  }
  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) throw denied('请使用管理员账号登录 Cloudflare Access。', 401);
  if (!issuers.has(issuer)) issuers.set(issuer, createRemoteJWKSet(new URL('/cdn-cgi/access/certs', issuer)));
  return verifyAdmin(token, issuers.get(issuer), issuer, env.ACCESS_AUD, env.ADMIN_EMAIL);
}

export async function verifyAdmin(token, keys, issuer, audience, email) {
  try {
    const { payload } = await jwtVerify(token, keys, { algorithms: ['RS256'], issuer, audience, requiredClaims: ['sub', 'email', 'exp'] });
    if (typeof payload.sub !== 'string' || !payload.sub || typeof payload.email !== 'string' || payload.email.toLowerCase() !== email.trim().toLowerCase()) throw denied();
    return payload.sub;
  } catch { throw denied('当前账号无权访问工作室，或登录已失效。'); }
}
