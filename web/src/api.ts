import { useCallback, useEffect, useRef, useState } from 'react';

export type Kind = 'avatar' | 'garment';
export type GarmentSource = 'owned' | 'considering';
export type LibraryItem = { id: string; name: string; kind: Kind; category: string; color: string; season: string; tags: string[]; imageUrl: string; source?: GarmentSource };
export type Look = { id: string; title: string; scene: string; tags: string[]; imageUrl: string };
export type Outfit = Look & { published: boolean };
export type Job = { id: string; status: string; title: string; error?: string | null };
export type PresetKind = 'scene' | 'pose';
export type Preset = { id: string; kind: PresetKind; name: string };
export const libraryUrl = '/api/admin/library';
export const jobsUrl = '/api/admin/jobs';
export const outfitsUrl = '/api/admin/outfits';
export const tryOnUrl = '/api/admin/tryon';
export const tryOnModelName = (model: string) => model === 'bytedance-seed/seedream-5-5' ? 'Seedream 5.5'
  : model === 'google/gemini-nano-banana-3' ? 'Nano Banana 3' : model;
export const presetsUrl = '/api/admin/presets';
export const rowUrl = (url: string, id: string) => `${url}/${encodeURIComponent(id)}`;
export const splitTags = (value: string) => [...new Set(value.split(/[,，、\n]/).map(tag => tag.trim()).filter(Boolean))];
export const messageOf = (err: unknown) => err instanceof Error ? err.message : '暂时无法完成请求，请重试。';
export const jsonBody = (method: 'POST' | 'PATCH', data: unknown, headers: Record<string,string> = {}): RequestInit => ({ method, headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(data) });

export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store', redirect: 'manual', ...options });
  const admin = url.startsWith('/api/admin/');
  const loginRedirect = response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400);
  if (admin && (loginRedirect || response.status === 401 || response.status === 403)) {
    window.dispatchEvent(new Event('studio-access-denied'));
    throw new ApiError('需要管理员身份，请通过 Access 验证后重试。', response.status || 401);
  }
  const text = await response.text();
  let body: any = null;
  if (text) {
    try { body = JSON.parse(text); } catch {
      throw new ApiError(`服务暂时无法返回数据（HTTP ${response.status}）`, response.status);
    }
  }
  if (!response.ok) throw new ApiError(typeof body?.error === 'string' ? body.error : `请求失败（HTTP ${response.status}）`, response.status);
  return body as T;
}

export function useList<T>(url: string | null) {
  const [revision, setRevision] = useState(0);
  const [state, setState] = useState<{ url: string | null; items: T[]; loading: boolean; error: string; ready: boolean }>({ url, items: [], loading: Boolean(url), error: '', ready: false });
  const reload = useCallback(() => setRevision(value => value + 1), []);
  useEffect(() => {
    if (!url) return;
    const controller = new AbortController();
    setState(previous => ({ url, items: previous.url === url ? previous.items : [], ready: previous.url === url && previous.ready, loading: true, error: '' }));
    request<{items: T[]}>(url, { signal: controller.signal }).then(result => {
      if (!Array.isArray(result?.items)) throw new Error('服务返回了无法读取的列表。');
      if (!controller.signal.aborted) setState({ url, items: result.items, ready: true, loading: false, error: '' });
    }).catch(err => {
      if (!controller.signal.aborted) setState(previous => ({ ...previous, error: messageOf(err), loading: false }));
    });
    return () => controller.abort();
  }, [url, revision]);
  return { ...(state.url === url ? state : { url, items: [] as T[], loading: Boolean(url), error: '', ready: false }), reload };
}

// Guard immediately as React state updates after the event. Errors stay with the relevant form.
export function useAction() {
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try { await action(); } catch (err) { setError(messageOf(err)); }
    finally { lock.current = false; setBusy(false); }
  }
  return { busy, error, run };
}
