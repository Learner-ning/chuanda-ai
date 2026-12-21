import { useEffect, useRef, useState } from 'react';
import { compressImage } from './compress';
import { newId } from './uuid';
import type { Kind } from './api';

export const categories = ['上装', '下装', '连衣裙'] as const;
export type Category = typeof categories[number];
export const aiCategories = [...categories, '鞋子'] as const;
export type Reference = { id: string; category: typeof aiCategories[number] };
export type Generation = {
  mode: 'mock' | 'live'; model: string; tier: 'standard' | 'quality';
  durationMs?: number; costUsd?: number; references: Reference[];
};
export type Piece = { id: string; created: number; kind: Kind; name: string; category: Category; owned: boolean; image: Blob };
// Keep the original primary garment ID so v1 snapshots still work without a database migration.
export type Snapshot = { id: string; created: number; kind: 'look'; name: string; avatarId: string; garmentId: string; method: 'ai' | 'manual'; image: Blob; generation?: Generation };
export type RecordImage = Piece | Snapshot;
export type Display<T extends RecordImage> = T & { url: string };

// Only blobs and their metadata are persisted. Object URLs belong to the current document.
function connect() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('vitrine-closet', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('photos', { keyPath: 'id' });
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
}
async function transact<T>(mode: IDBTransactionMode, request: (store: IDBObjectStore) => IDBRequest<T>) {
  try {
    const db = await connect();
    try {
      return await new Promise<T>((resolve, reject) => {
        const tx = db.transaction('photos', mode);
        const op = request(tx.objectStore('photos'));
        tx.oncomplete = () => resolve(op.result);
        tx.onabort = () => reject(tx.error);
      });
    } finally { db.close(); }
  } catch (error) {
    if (error instanceof DOMException && error.name === 'QuotaExceededError') throw new Error('浏览器存储空间不足，请下载并清理不需要的照片。');
    throw new Error('无法使用本机衣橱，请允许此网站存储数据并使用普通浏览窗口。');
  }
}

export async function makePiece(file: File, kind: Kind, category: Category): Promise<Piece> {
  const image = await compressImage(file, kind === 'garment', 1536);
  const name = file.name.replace(/\.[^.]+$/, '').trim().slice(0, 80) || (kind === 'avatar' ? '我的照片' : category);
  return { id: newId(), kind, name, created: Date.now(), category, owned: false, image };
}
export function useCloset() {
  const [items, setItems] = useState<Display<RecordImage>[]>([]);
  const [error, setError] = useState('');
  const [ready, setReady] = useState(false);
  const urls = useRef(new Map<string,string>());
  function display<T extends RecordImage>(record: T): Display<T> {
    let url = urls.current.get(record.id);
    if (!url) {
      url = URL.createObjectURL(record.image);
      urls.current.set(record.id, url);
    }
    return { ...record, url };
  }
  useEffect(() => {
    let mounted = true;
    const cache = urls.current;
    transact<RecordImage[]>('readonly', store => store.getAll()).then(records => {
      if (!mounted) return;
      setItems(records.sort((a,b) => b.created - a.created).map(display));
      setReady(true);
    }).catch(error => { if (mounted) setError(error.message); });
    return () => {
      mounted = false;
      cache.forEach(url => URL.revokeObjectURL(url));
      cache.clear();
    };
  }, []);
  async function put(record: RecordImage | Display<RecordImage>) {
    const data = { ...record };
    if ('url' in data) delete (data as { url?: string }).url;
    await transact('readwrite', store => store.put(data));
    const next = display(data);
    setItems(current => [next, ...current.filter(item => item.id !== data.id)].sort((a,b) => b.created - a.created));
  }
  async function remove(id: string) {
    await transact('readwrite', store => store.delete(id));
    const url = urls.current.get(id);
    if (url) URL.revokeObjectURL(url);
    urls.current.delete(id);
    setItems(current => current.filter(item => item.id !== id));
  }
  const pieces = items.filter((item): item is Display<Piece> => item.kind !== 'look');
  const looks = items.filter((item): item is Display<Snapshot> => item.kind === 'look');
  return { pieces, looks, ready, error, put, remove };
}
