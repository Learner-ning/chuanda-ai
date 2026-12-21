import { useEffect, useState } from 'react';
import { compressImage } from './compress';
import { productPhoto } from './productPhoto';
import { Dialog, Failure, Spark } from './ui';
import { useAction } from './api';
import { aiCategories, type Display, type Generation, type Piece, type Reference } from './closet';

type Photo = Display<Piece>;
type Prepared = { image: Blob; url: string };
type Result = { image: Blob; generation: Generation };
const endpoint = '/api/tryon';
const options = { mode: 'same-origin', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer' } as const;

async function jpeg(blob: Blob) {
  const image = await compressImage(new File([blob], 'reference', { type: blob.type }), false, 1536);
  if (image.type !== 'image/jpeg') throw new Error('浏览器无法导出 JPEG 图片，请更换浏览器再试。');
  return image;
}
function metric(headers: Headers, name: string) {
  const raw = headers.get(name);
  const value = Number(raw);
  return raw?.trim() && Number.isFinite(value) && value >= 0 ? value : undefined;
}
async function generate(data: FormData, passcode: string, mode: Generation['mode'], tier: Generation['tier'], references: Reference[]): Promise<Result> {
  let response: Response;
  const signal = AbortSignal.timeout(120000);
  try {
    response = await fetch(endpoint, {
      ...options, method: 'POST', headers: { 'X-Tryon-Passcode': encodeURIComponent(passcode), 'X-Tryon-Mode': mode }, body: data, signal,
    });
  } catch {
    throw new Error((signal.aborted ? '试穿已超时。' : '连接中断。') + (mode === 'live' ? '本次可能已计费，请先核对生成记录。' : '请稍后重试。'));
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(typeof body?.error === 'string' ? body.error : '试穿服务暂时不可用，请稍后重试。');
  }
  const headers = response.headers;
  const model = headers.get('X-Tryon-Model');
  if (headers.get('X-Tryon-Mode') !== mode || !model) throw new Error('服务模式或模型信息异常，请重新打开试穿窗口。');
  const image = await response.blob().catch(() => { throw new Error('试穿图下载中断，请检查网络。'); });
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(image.type) || !image.size || image.size > 8 * 1024 * 1024) throw new Error('返回的图片格式或大小不受支持。');
  try { (await createImageBitmap(image)).close(); } catch { throw new Error('试穿图损坏，无法显示。'); }
  return { image, generation: { mode, model, tier, references, durationMs: metric(headers, 'X-Tryon-Duration-Ms'), costUsd: metric(headers, 'X-Tryon-Cost-Usd') } };
}

export function ComputerTryOn({ avatar, clothes, initial, initialTier, close, done }: {
  avatar: Photo; clothes: Photo[]; initial: Reference[]; initialTier: Generation['tier'];
  close: (references: Reference[], tier: Generation['tier']) => void; done: (image: Blob, generation: Generation) => Promise<void>;
}) {
  const [garments, setGarments] = useState(() => initial.map(ref => clothes.find(item => item.id === ref.id)!));
  const [types, setTypes] = useState<Record<string, Reference['category']>>(() => Object.fromEntries(initial.map(ref => [ref.id, ref.category])));
  const [tier, setTier] = useState(initialTier);
  const [passcode, setPasscode] = useState('');
  const [mode, setMode] = useState<Generation['mode']>();
  const [attempt, setAttempt] = useState(0);
  const [problem, setProblem] = useState('');
  const [crops, setCrops] = useState<Record<string, Prepared>>();
  const [originals, setOriginals] = useState<Record<string, boolean>>({});
  const [seconds, setSeconds] = useState(0);
  const [stage, setStage] = useState('');
  const [pending, setPending] = useState<Result>();
  const action = useAction();
  const references = garments.map(item => ({ id: item.id, category: types[item.id] ?? item.category }));
  const locked = action.busy || Boolean(pending);
  const dismiss = () => close(references, tier);
  useEffect(() => {
    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 15000);
    let active = true;
    fetch(endpoint, { ...options, signal: controller.signal }).then(async response => {
      const status = response.ok && await response.json();
      if (!active) return;
      if (status.mode !== 'mock' && status.mode !== 'live') throw new Error();
      setMode(status.mode);
      if (status.configured !== true) setProblem('试穿服务尚未配置完成，请联系站主。');
    }).catch(() => {
      if (active) setProblem('无法连接试穿服务，请检查网络后重试。');
    }).finally(() => window.clearTimeout(timeout));
    return () => { active = false; window.clearTimeout(timeout); controller.abort(); };
  }, [attempt]);
  useEffect(() => {
    let active = true;
    const next: Record<string, Prepared> = {};
    async function prepare() {
      for (const garment of garments) {
        const image = await productPhoto(garment.image).catch(() => null);
        if (!active) return;
        if (image) next[garment.id] = { image, url: URL.createObjectURL(image) };
      }
      setCrops(next);
    }
    void prepare();
    return () => { active = false; Object.values(next).forEach(crop => URL.revokeObjectURL(crop.url)); };
  }, [garments]);
  useEffect(() => {
    if (!action.busy) return;
    const start = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - start) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, [action.busy]);
  const isSelected = (item: Photo) => garments.some(garment => garment.id === item.id);
  function toggle(item: Photo) {
    if (!isSelected(item) && garments.length >= 3) return;
    setCrops(undefined);
    setGarments(isSelected(item) ? garments.filter(piece => piece.id !== item.id) : [...garments, item]);
  }
  const preview = (item: Photo) => !originals[item.id] && crops?.[item.id] || item;
  async function send() {
    if (!mode || problem || !passcode.trim() || !crops) return;
    setSeconds(0);
    let result = pending;
    if (!result) {
      setStage('压缩图片');
      const data = new FormData();
      data.set('avatar', await jpeg(avatar.image), 'person.jpg');
      for (const [index, item] of garments.entries()) {
        data.append('garment', await jpeg(preview(item).image), `garment-${index + 1}.jpg`);
        data.append('category', references[index].category);
      }
      data.set('model', tier);
      setStage(mode === 'mock' ? '模拟试穿中' : '生成中');
      result = await generate(data, passcode, mode, tier, references);
      // A failed IndexedDB write must never trigger another paid generation.
      setPending(result);
    }
    setStage('保存到本机');
    await done(result.image, result.generation);
  }
  return <Dialog title="AI 试穿" onClose={dismiss} busy={action.busy}>
    <div className="try-ai">
      <div className="try-pair">
        <figure><img src={avatar.url} alt="选中的人物"/><figcaption>人物照</figcaption></figure>
        {garments.map((item, index) => <figure key={item.id}>
          <img src={preview(item).url} alt={item.name}/>
          <select aria-label={`第 ${index + 1} 件品类`} disabled={locked} value={references[index].category}
            onChange={event => setTypes({ ...types, [item.id]: event.target.value as Reference['category'] })}>
            {aiCategories.map(type => <option key={type}>{type}</option>)}
          </select>
        </figure>)}
      </div>
      {garments.map((item, index) => crops?.[item.id] && <label key={item.id} className="try-crop">
        <input type="checkbox" checked={!originals[item.id]} disabled={locked} onChange={event => setOriginals({ ...originals, [item.id]: !event.target.checked })}/>裁掉第 {index+1} 件的截图边栏和价格，保留衣橱原图
      </label>)}
      {clothes.length > 1 ? <div>
        <div className="try-ai-label">再搭一件 <span>已选 {garments.length} / 3 件 · 再点可取消加选</span></div>
        <div className="try-strip" role="group" aria-label="加选衣物">{clothes.filter(item => item.id !== garments[0].id).map(item => {
          const chosen = isSelected(item);
          return <button key={item.id} title={item.name} aria-label={item.name} aria-pressed={chosen} disabled={locked || (!chosen && garments.length === 3)} onClick={() => toggle(item)}><img src={item.url} alt="" loading="lazy"/></button>;
        })}</div>
      </div> : <p className="muted">可返回上传更多衣物，每次最多试穿 3 件。</p>}
      <div className="form-fields">
        <label>生图模型<select value={tier} disabled={locked} onChange={event => setTier(event.target.value as Generation['tier'])}>
          <option value="standard">标准 · Seedream 5.5</option><option value="quality">高质量 · Nano Banana 3</option>
        </select></label>
        <label>访问口令<input type="password" autoComplete="off" value={passcode} disabled={locked} onChange={event => setPasscode(event.target.value)} placeholder="关闭窗口后清空"/></label>
      </div>
      {!mode && !problem && <p role="status">正在检查试穿服务，尚未发送照片…</p>}
      {mode === 'mock' && <p className="try-mode"><strong>模拟模式</strong> · 仅向本站发送所选照片，返回人物原图。本站服务器不留图，不调用付费模型，结果只保存在本机。</p>}
      {mode === 'live' && <p className="try-mode"><strong>付费生成</strong> · {tier === 'standard' ? `按 1K 出图，本次预估 $${(0.02 + 0.008 * (garments.length + 1)).toFixed(3)}。` : '按实际使用的 token 计费。'}参考图会交给 OpenRouter 及模型服务商处理，结果保存在本机和站主的私有云端，不自动公开。</p>}
      <p className="muted">请确认品类和预览图片，仅提交你有权处理的照片。</p>
      <Failure error={problem || action.error}/>
      {pending && action.error && <p className="muted">已收到图片，可重试本机保存，无需重新生成。</p>}
      {action.busy && <div className="try-progress" role="status"><span className="spinner"/>{stage} · {seconds} 秒</div>}
      <div className="actions"><button className="button secondary" disabled={action.busy} onClick={dismiss}>返回</button>
        {problem ? <button className="button primary" onClick={() => { setProblem(''); setMode(undefined); setAttempt(n => n + 1); }}>重新连接</button> :
          <button className="button primary" disabled={action.busy || !mode || !crops || !passcode.trim()} onClick={() => void action.run(send)}>
            <Spark size={16}/>{action.busy ? '处理中…' : pending ? '重试保存' : !crops ? '准备图片…' : mode === 'mock' ? (action.error ? '重试模拟' : '确认模拟试穿') : (action.error ? '重新发送并生成' : '确认发送并生成')}
          </button>}
      </div>
    </div>
  </Dialog>;
}
