import { normalizeImage } from './images.mjs';
import { imageProvider } from './provider.mjs';
import { fail, missing } from './business-core.mjs';
import { library, outfits, showcase } from './business-catalog.mjs';
import { consume, jobs } from './business-jobs.mjs';
import { combinations } from './business-combinations.mjs';
export { maintain } from './business-maintenance.mjs';

async function route(request, env, owner) {
  const { pathname } = new URL(request.url);
  const publicRoute = /^\/api\/showcase(?:\/([^/]+)\/(image))?$/.exec(pathname);
  if (publicRoute) return showcase(request, env, publicRoute[1], Boolean(publicRoute[2]));
  const admin = /^\/api\/admin\/(library|jobs|outfits|combinations)(?:\/([^/]+)(?:\/(image))?)?$/.exec(pathname);
  if (!admin) throw missing();
  if (typeof owner !== 'string' || !owner.trim()) throw fail(401, '请先登录');
  const [, resource, id, image] = admin;
  if (resource === 'library') return library(request, env, owner, id, Boolean(image), normalizeImage);
  if (resource === 'outfits') return outfits(request, env, owner, id, Boolean(image));
  if (image) throw missing();
  if (resource === 'combinations') return combinations(request, env.DB, owner, id);
  return jobs(request, env, owner, id, imageProvider);
}

export async function handleBusiness(request, env, owner) {
  try { return await route(request, env, owner); }
  catch (error) {
    if (Number.isInteger(error?.status)) throw error;
    throw Object.assign(fail(503, '业务存储暂不可用，请稍后重试'), { cause: error });
  }
}

export async function consumeJobs(batch, env) {
  return consume(batch, env, imageProvider, normalizeImage);
}
