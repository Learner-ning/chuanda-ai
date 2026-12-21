import React, { useEffect, useRef, useState, type FormEvent } from 'react';
import { jobsUrl, jsonBody, presetsUrl, request, rowUrl, splitTags, useAction, useList, type Job, type Kind, type LibraryItem, type Preset, type PresetKind } from './api';
import { Confirm, Empty, Failure, Icon, Loading, Photo } from './ui';
import { kindName, libraryImage } from './Library';
import { Presets, presetNames } from './Presets';
import { tryOnModelName, tryOnUrl } from './api';
import { newId } from './uuid';

const statusNames: Record<string,string> = { queued:'排队中', pending:'待处理', running:'生成中', processing:'生成中', succeeded:'已完成', completed:'已完成', failed:'失败', cancelled:'已取消', canceled:'已取消' };
const isActive = (status: string) => ['queued','pending','running','processing'].includes(status);
const receipts = new Map<string,string>();
async function idempotencyReceipt(payload: string) {
  // Without SubtleCrypto, keep the request data only in memory for retries.
  const bytes = await globalThis.crypto?.subtle?.digest('SHA-256', new TextEncoder().encode(payload));
  const slot = bytes && 'vitrine:job:' + Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2,'0')).join('');
  const memoryKey = slot ?? payload;
  let key = receipts.get(memoryKey);
  try { if (slot) key ||= sessionStorage.getItem(slot) || undefined; } catch { /* Per-tab memory still covers retries. */ }
  key ||= newId();
  receipts.set(memoryKey, key);
  try { if (slot) sessionStorage.setItem(slot,key); } catch { /* Storage may be disabled. */ }
  return {key, finish: () => { receipts.delete(memoryKey); try { if (slot) sessionStorage.removeItem(slot); } catch { /* Optional storage. */ } }};
}
function AssetPicker({kind, items, value, select}: {kind:Kind; items:LibraryItem[]; value:string; select:(id:string)=>void}) {
  const candidates = items.filter(item => item.kind===kind);
  const selected = candidates.find(item => item.id===value);
  return <div className="asset-picker"><div className="picker-image">{selected ? <Photo src={libraryImage(selected)} alt={selected.name}/> : <Icon name={kind==='avatar'?'image':'hanger'} size={26}/>}</div><label>{kindName[kind]}参考<select required value={selected?.id || ''} onChange={e => select(e.target.value)}><option value="">{candidates.length ? `选择${kindName[kind]}` : `尚无${kindName[kind]}素材`}</option>{candidates.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label></div>;
}
function JobRow({job, reload, notify}: {job:Job;reload:()=>void;notify:(text:string)=>void}) {
  const [cancel,setCancel] = useState(false);
  const action = useAction();
  return <li className="job-row"><div className="job-meta"><strong>{job.title || '未命名任务'}</strong><small>任务编号 {job.id}</small>{job.error && <p className="job-error">{job.error}</p>}</div><span className={`status ${isActive(job.status) ? 'waiting' : job.status==='failed' ? 'failed' : ''}`}>{statusNames[job.status] || job.status}</span>{isActive(job.status) && <button className="text-button" onClick={() => setCancel(true)}>取消任务</button>}{cancel && <Confirm title="取消生成任务？" detail={`将请求停止「${job.title || job.id}」。`} actionLabel="确认取消" onClose={() => setCancel(false)} busy={action.busy} error={action.error} onConfirm={() => void action.run(async () => {await request(rowUrl(jobsUrl,job.id),{method:'DELETE'});setCancel(false);reload();notify('已提交取消请求。');})}/>}</li>;
}
type Attempt = { id: string; model: string; mode: 'mock' | 'live'; status: string; createdAt: number; duration: number | null; cost: number; errorStatus: number | null };
function TryOnHistory() {
  const history = useList<Attempt>(`${tryOnUrl}?view=history`);
  if (history.error) return <Failure error={history.error} retry={history.reload}/>;
  if (!history.items.length) return null;
  return <section aria-label="试穿记录">
    <div className="section-title"><div><h2>试穿记录</h2><p className="muted">最近 100 次请求，重试单独计数。实际费用以 OpenRouter 账单为准。</p></div>
      <button className="button secondary" onClick={history.reload} disabled={history.loading}><Icon name="refresh"/>刷新</button></div>
    <ul className="job-list">{history.items.map(item => <li key={item.id} className="job-row">
      <div className="job-meta"><strong>{item.mode === 'mock' ? '模拟' : '云端'} · {tryOnModelName(item.model)}</strong>
        <small>{new Date(item.createdAt).toLocaleString('zh-CN')}
          {item.duration !== null && ` · ${(item.duration / 1000).toFixed(1)} 秒`}
          {item.mode === 'mock' ? ' · 免费' : item.status === 'succeeded' || item.cost ? ` · 预估 $${item.cost.toFixed(4)}` : ' · 费用待核对'}</small>
      </div><span className={`status ${item.status === 'failed' ? 'failed' : ''}`}>{item.errorStatus === 504 ? '超时' : statusNames[item.status]}</span>
    </li>)}</ul>
  </section>;
}
export function Jobs({notify}: {notify:(text:string)=>void}) {
  return <><TryOnHistory/><StudioJobs notify={notify}/></>;
}
function StudioJobs({notify}: {notify:(text:string)=>void}) {
  const jobs = useList<Job>(jobsUrl);
  const {items, loading, reload} = jobs;
  useEffect(() => {
    if (loading) return;
    function refreshWhenVisible() {
      if (document.visibilityState === 'visible') reload();
    }
    const timer = items.some(job => isActive(job.status)) && document.visibilityState === 'visible'
      ? window.setTimeout(refreshWhenVisible, 6000)
      : undefined;
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', refreshWhenVisible);
    };
  }, [items, loading, reload]);
  return <section><div className="section-title"><div><span className="eyebrow">JOB QUEUE</span><h2>任务记录</h2></div><button className="button secondary" disabled={jobs.loading} onClick={jobs.reload}><Icon name="refresh"/>刷新状态</button></div>{jobs.loading && !jobs.ready && <Loading/>}<Failure error={jobs.error} retry={jobs.reload}/>{jobs.ready && !jobs.items.length && !jobs.error && <Empty title="还没有生成任务" icon="clock">在创作台提交一次搭配后，即可在此查看进度。</Empty>}{jobs.items.length>0 && <ul className="job-list">{jobs.items.map(job => <JobRow key={job.id} job={job} reload={jobs.reload} notify={notify}/>)}</ul>}</section>;
}
export function Generate({items,toLibrary,toJobs,notify}: {items:LibraryItem[];toLibrary:()=>void;toJobs:()=>void;notify:(text:string)=>void}) {
  const [avatarId,setAvatar] = useState('');
  const [garmentId,setGarment] = useState('');
  const [scene,setScene] = useState('');
  const [pose,setPose] = useState('');
  const [manage,setManage] = useState<PresetKind|null>(null);
  const presets = useList<Preset>(presetsUrl);
  const action = useAction();
  const composing = useRef(false);
  const ready = items.some(i=>i.kind==='avatar') && items.some(i=>i.kind==='garment');
  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing.current) return;
    const data = new FormData(event.currentTarget);
    void action.run(async () => {
      const payload = {avatarId,garmentId,title:String(data.get('title')||'').trim(),scene:scene.trim(),pose:pose.trim(),tags:splitTags(String(data.get('tags')||''))};
      if (!payload.title || !payload.scene || !payload.pose || !avatarId || !garmentId) throw new Error('请选择人物与衣物，并填写标题、场景和姿势。');
      const receipt = await idempotencyReceipt(JSON.stringify(payload));
      const result = await request<{jobId:string;status:string}>(jobsUrl,jsonBody('POST',payload,{'Idempotency-Key':receipt.key}));
      if (!result?.jobId) throw new Error('未收到任务编号，请用原参数重试。');
      receipt.finish(); notify(`已提交「${payload.title}」 · ${statusNames[result.status] || result.status}`); toJobs();
    });
  }
  return <section><div className="section-title"><div><span className="eyebrow">STYLE COMPOSER</span><h2>穿搭创作台</h2></div></div><form className="composer" onSubmit={submit} onCompositionStart={() => {composing.current=true;}} onCompositionEnd={() => {composing.current=false;}}><fieldset className="form-fields" disabled={action.busy}>
    <div className="form-section"><h3>参考素材</h3><div className="pickers"><AssetPicker kind="avatar" items={items} value={avatarId} select={setAvatar}/><AssetPicker kind="garment" items={items} value={garmentId} select={setGarment}/></div>{!ready && <p className="inline-hint">每次生成需要一张人物图和一张衣物图。<button type="button" className="text-button" onClick={toLibrary}>前往衣橱上传 ↗</button></p>}</div>
    <div className="form-section"><h3>造型设定</h3><label>作品标题<input name="title" required placeholder="为这套穿搭起一个名字"/></label>{(['scene','pose'] as const).map(kind => {
      const value = kind==='scene' ? scene : pose;
      const change = kind==='scene' ? setScene : setPose;
      const choices = presets.items.filter(i => i.kind===kind);
      return <div className="preset-field" key={kind}><div className="label-row"><label htmlFor={`input-${kind}`}>{presetNames[kind]}</label><button className="text-button" type="button" onClick={() => setManage(kind)}>管理预设</button></div><textarea id={`input-${kind}`} rows={2} value={value} onChange={e => change(e.target.value)} required placeholder={kind==='scene'?'例如，午后自然光下的街角咖啡馆':'例如，侧身站立，一只手整理袖口'}/>{choices.length>0 && <select className="preset-select" aria-label={`套用${presetNames[kind]}预设`} value="" onChange={e => change(e.target.value)}><option value="">套用已有{presetNames[kind]}…</option>{choices.map(i => <option key={i.id} value={i.name}>{i.name}</option>)}</select>}</div>;
    })}<Failure error={presets.error} retry={presets.reload}/><label>作品标签<input name="tags" placeholder="多个标签以逗号分隔"/></label></div></fieldset><Failure error={action.error}/><div className="composer-submit"><span className="muted">作品生成后，可在作品管理中预览并发布。</span><button className="button primary" disabled={action.busy || !ready}><Icon name="plus"/>{action.busy ? '正在提交…' : '提交生成'}</button></div></form>{manage && <Presets kind={manage} items={presets.items} error={presets.error} reload={presets.reload} close={() => setManage(null)}/>}</section>;
}
