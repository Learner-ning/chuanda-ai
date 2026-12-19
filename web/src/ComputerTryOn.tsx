import { useEffect, useState } from 'react';
import { compressImage } from './compress';
import { productPhoto } from './productPhoto';
import { Dialog, Failure, Spark } from './ui';
import { useAction } from './api';
import type { Display, Piece } from './closet';

const companion = 'http://127.0.0.1:48763';
const options = { credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' } as const;
const offline = '浏览器未连到试衣服务。请在这台电脑上运行「启动AI试衣」，并在浏览器的网站权限中允许访问本地网络。';
async function check(signal = AbortSignal.timeout(15000)) {
  let status;
  try {
    const response = await fetch(companion + '/health', { ...options, signal });
    status = response.ok && await response.json();
  } catch { throw new Error(offline); }
  if (status?.service !== 'vitrine-tryon') throw new Error('本机端口正在被其他服务使用，未发送照片。');
  if (status.ready !== true) throw new Error('试衣服务已启动，但 Magpie 图像工具尚未就绪。请打开 Magpie 后重试。');
}
async function jpeg(blob: Blob) {
  return compressImage(new File([blob], 'reference', { type: blob.type }), false, 1024);
}
export function ComputerTryOn({ avatar, garment, close, done }: {
  avatar: Display<Piece>; garment: Display<Piece>; close: () => void; done: (image: Blob) => Promise<void>;
}) {
  const [attempt, setAttempt] = useState(0);
  const [connection, setConnection] = useState<'checking' | 'ready' | 'failed'>('checking');
  const [problem, setProblem] = useState('');
  const [crop, setCrop] = useState<{ image: Blob; url: string } | null>();
  const [useCrop, setUseCrop] = useState(true);
  useEffect(() => {
    let active = true;
    let url = '';
    setCrop(undefined);
    setUseCrop(true);
    productPhoto(garment.image).catch(() => null).then(image => {
      if (!active) return;
      if (image) url = URL.createObjectURL(image);
      setCrop(image ? { image, url } : null);
    });
    return () => { active = false; if (url) URL.revokeObjectURL(url); };
  }, [garment.image]);
  const reference = useCrop && crop ? crop : garment;
  const connected = connection === 'ready';
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    let active = true;
    check(controller.signal).then(() => {
      if (active) setConnection('ready');
    }).catch(error => {
      if (active) { setConnection('failed'); setProblem(error.message); }
    }).finally(() => window.clearTimeout(timeout));
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [attempt]);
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
    try { await check(); } catch (error) {
      setConnection('failed');
      setProblem(error instanceof Error ? error.message : offline);
      return;
    }
    const data = new FormData();
    data.set('avatar', await jpeg(avatar.image), 'person.jpg');
    data.set('garment', await jpeg(reference.image), 'garment.jpg');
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
    <div className="try-pair"><img src={avatar.url} alt="选中的人物"/><img src={reference.url} alt={garment.category}/></div>
    {crop && <label className="try-crop"><input type="checkbox" checked={useCrop} disabled={action.busy} onChange={event => setUseCrop(event.target.checked)}/>裁掉购物截图边栏和价格，保留衣橱原图</label>}
    {connected ? <><p>已连接这台电脑的 Magpie。确认后将把上面两张照片交给已配置的图像模型，生成一次{garment.category}试穿图，可能消耗模型额度。</p>
      <p className="muted">请使用你有权处理的照片。结果自动保存在本机，人物和服装细节可能有偏差，无法判断真实尺码。</p></> :
      <>{connection === 'checking' && <p role="status">正在连接本机试衣服务… 如果浏览器询问，请允许访问本地网络。</p>}
      <Failure error={problem}/><p className="muted">检查连接不会发送照片。手机或其他设备可以直接使用手动试搭。</p></>}
    {connected && <Failure error={action.error}/>}
    <div className="actions"><button className="button secondary" disabled={action.busy} onClick={close}>返回</button>
      {connected && <button className="button primary" disabled={action.busy || crop === undefined} onClick={() => void action.run(send)}>
        <Spark size={16}/>{action.busy ? `生成中 · ${seconds} 秒` : crop === undefined ? '准备图片…' : '确认发送并生成'}
      </button>}
      {connection === 'failed' && <button className="button primary" onClick={() => { setProblem(''); setConnection('checking'); setAttempt(n => n+1); }}>重新连接</button>}
    </div>
  </Dialog>;
}
