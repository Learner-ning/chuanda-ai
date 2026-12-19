import { useEffect, useState } from 'react';
import { compressImage } from './compress';
import { Dialog, Failure, Spark } from './ui';
import { useAction } from './api';
import type { Display, Piece } from './closet';

const companion = 'http://127.0.0.1:48763';
const options = { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' } as const;
const offline = '未连接到本机试衣服务。请在这台电脑上开启 Magpie 和「启动AI试衣」，并允许浏览器连接本地网络。';
async function check() {
  try {
    const response = await fetch(companion + '/health', { ...options, signal: AbortSignal.timeout(6000) });
    const status = await response.json();
    if (response.ok && status.service === 'vitrine-tryon' && status.ready === true) return;
  } catch { /* No upload is attempted if the companion is absent. */ }
  throw new Error(offline);
}
async function jpeg(blob: Blob) {
  if (blob.type === 'image/jpeg') return blob;
  return compressImage(new File([blob], 'reference', { type: blob.type }));
}
export function ComputerTryOn({ avatar, garment, close, done }: {
  avatar: Display<Piece>; garment: Display<Piece>; close: () => void; done: (image: Blob) => Promise<void>;
}) {
  const [connected, setConnected] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const action = useAction();
  useEffect(() => {
    if (!connected || !action.busy) return;
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [connected, action.busy]);
  async function send() {
    setSeconds(0);
    await check();
    const data = new FormData();
    data.set('avatar', await jpeg(avatar.image), 'person.jpg');
    data.set('garment', await jpeg(garment.image), 'garment.jpg');
    data.set('category', garment.category);
    let response: Response;
    try {
      response = await fetch(companion + '/tryon', { ...options, method: 'POST', headers: { 'X-Vitrine-Tryon': '1' }, body: data, signal: AbortSignal.timeout(265000) });
    } catch { throw new Error('连接中断或等待超时。生成可能已经开始，请先查看 Magpie 记录，避免重复扣费。'); }
    if (!response.ok) {
      const body = await response.json().catch(() => null);
      throw new Error(body?.error || '暂时无法完成试穿，请检查电脑上的图像服务。');
    }
    const image = await response.blob();
    if (!['image/jpeg', 'image/png'].includes(image.type) || image.size > 8 * 1024 * 1024) throw new Error('返回的图片格式或大小不受支持。');
    const decoded = await createImageBitmap(image);
    decoded.close();
    await done(image);
  }
  return <Dialog title="AI 试穿" onClose={close} busy={action.busy}>
    <div className="try-pair"><img src={avatar.url} alt="选中的人物"/><img src={garment.url} alt={garment.category}/></div>
    {connected ? <><p>已连接这台电脑的 Magpie。确认后将把上面两张照片交给已配置的图像模型，生成一次{garment.category}试穿图，可能消耗模型额度。</p>
      <p className="muted">请使用你有权处理的照片。结果自动保存在本机，人物和服装细节可能有偏差，无法判断真实尺码。</p></> :
      <><p>在安装了 Magpie 的电脑上，双击项目中的「启动AI试衣」，保持窗口开启，再检查连接。</p>
      <p className="muted">检查连接不会发送照片。手机或其他设备可以直接使用手动试搭。</p></>}
    <Failure error={action.error}/>
    <div className="actions"><button className="button secondary" disabled={action.busy} onClick={close}>返回</button>
      <button className="button primary" disabled={action.busy} onClick={() => void action.run(connected ? send : async () => { await check(); setConnected(true); })}>
        <Spark size={16}/>{connected ? action.busy ? `生成中 · ${seconds} 秒` : '确认发送并生成' : action.busy ? '正在连接…' : '检查连接'}
      </button>
    </div>
  </Dialog>;
}
