import React, { useState, type FormEvent } from 'react';
import { jsonBody, outfitsUrl, request, rowUrl, splitTags, tryOnModelName, tryOnUrl, useAction, useList, type Outfit } from './api';
import { Confirm, Dialog, Empty, Failure, Icon, Loading, Photo, Tags } from './ui';

type Operation = 'preview' | 'edit' | 'publication' | 'delete';
function imageUrl(item: Outfit) {return item.imageUrl || `${rowUrl(outfitsUrl,item.id)}/image`;}
function OutfitAction({item, operation, close, done}: {item:Outfit;operation:Operation;close:()=>void;done:(text:string)=>void}) {
  const action = useAction();
  const url = rowUrl(outfitsUrl,item.id);
  if (operation==='preview') return <Dialog title={item.title} onClose={close} wide><div className="lightbox-image"><Photo src={imageUrl(item)} alt={item.title} eager/></div><div className="lightbox-meta"><div>{item.scene && <p>{item.scene}</p>}<Tags tags={item.tags}/></div><span className="status">{item.published?'已发布':'仅自己可见'}</span></div></Dialog>;
  if (operation==='edit') {
    function submit(event:FormEvent<HTMLFormElement>) {
      event.preventDefault(); const data = new FormData(event.currentTarget);
      void action.run(async () => {
        const title = String(data.get('title')||'').trim();
        if (!title) throw new Error('请输入作品标题。');
        await request(url,jsonBody('PATCH',{title,tags:splitTags(String(data.get('tags')||''))}));
        done('作品资料已保存。');
      });
    }
    return <Dialog title="编辑作品资料" onClose={close} busy={action.busy}><form onSubmit={submit}><fieldset className="form-fields" disabled={action.busy}><label>作品标题<input name="title" defaultValue={item.title} required/></label><label>标签<input name="tags" defaultValue={item.tags?.join('，')} placeholder="多个标签以逗号分隔"/></label></fieldset><Failure error={action.error}/><div className="actions"><button type="button" className="button secondary" disabled={action.busy} onClick={close}>返回</button><button className="button primary" disabled={action.busy}>{action.busy?'保存中…':'保存修改'}</button></div></form></Dialog>;
  }
  const remove = operation==='delete';
  const label = remove ? '删除' : item.published ? '撤回' : '发布';
  const detail = remove ? `将删除「${item.title}」及其作品图片。` : item.published ? `「${item.title}」将从访客橱窗移除。` : `任何访客都可以在橱窗查看「${item.title}」的图片、标题、场景和标签。`;
  return <Confirm title={`${label}作品？`} detail={detail} actionLabel={`确认${label}`} onClose={close} busy={action.busy} error={action.error} onConfirm={() => void action.run(async () => {
    await request(url,remove ? {method:'DELETE'} : jsonBody('PATCH',{published:!item.published})); done(`作品已${label}。`);
  })}/>;
}
type PrivateResult = { id: string; model: string; createdAt: number; duration: number; cost: number };
function PrivateTryOns({notify}: {notify:(text:string)=>void}) {
  const data = useList<PrivateResult>(tryOnUrl);
  const [preview, setPreview] = useState<PrivateResult | null>(null);
  const [remove, setRemove] = useState<PrivateResult | null>(null);
  const action = useAction();
  const name = (item: PrivateResult) => tryOnModelName(item.model);
  if (data.error) return <Failure error={data.error} retry={data.reload}/>;
  if (!data.items.length) return null;
  return <section aria-label="云端试穿作品">
    <div className="section-title"><div><h2>云端试穿</h2><p className="muted">仅站主可见，包含使用本站口令生成的试穿图。</p></div>
      <button className="button secondary" onClick={data.reload} disabled={data.loading}><Icon name="refresh"/>刷新</button></div>
    <div className="asset-grid">{data.items.map(item => <article className="asset-card" key={item.id}>
      <button className="asset-picture preview-button" aria-label={`查看试穿图，${name(item)}`} onClick={() => setPreview(item)}>
        <Photo src={rowUrl(tryOnUrl, item.id)} alt={name(item)}/><span className="type-label">仅站主可见</span>
      </button>
      <div className="asset-content"><h3>{name(item)}</h3><p className="muted">{new Date(item.createdAt).toLocaleString('zh-CN')}</p>
        <p className="muted">{(item.duration / 1000).toFixed(1)} 秒 · 预估 ${item.cost.toFixed(4)}</p>
        <div className="card-actions"><a className="text-button" href={rowUrl(tryOnUrl, item.id)} download>下载</a>
          <button className="text-button danger" onClick={() => setRemove(item)}>删除</button></div></div>
    </article>)}</div>
    {preview && <Dialog title={name(preview)} onClose={() => setPreview(null)} wide><div className="lightbox-image"><Photo src={rowUrl(tryOnUrl, preview.id)} alt="云端试穿图" eager/></div></Dialog>}
    {remove && <Confirm title="删除云端试穿图？" detail="将删除这张云端图片，保留费用记录。各设备上已保存的本机副本不受影响。" actionLabel="确认删除" busy={action.busy} error={action.error} onClose={() => setRemove(null)} onConfirm={() => void action.run(async () => {
      await request(rowUrl(tryOnUrl, remove.id), { method: 'DELETE' });
      setRemove(null); data.reload(); notify('已删除云端试穿图。');
    })}/>}
  </section>;
}

export function Outfits({notify}: {notify:(text:string)=>void}) {
  return <><PrivateTryOns notify={notify}/><PublishedOutfits notify={notify}/></>;
}

function PublishedOutfits({notify}: {notify:(text:string)=>void}) {
  const data = useList<Outfit>(outfitsUrl);
  const [filter,setFilter] = useState('全部');
  const [action,setAction] = useState<{item:Outfit;operation:Operation}|null>(null);
  const items = data.items.filter(item => filter==='全部' || (filter==='已发布')===Boolean(item.published));
  return <section><div className="section-title"><div><span className="eyebrow">PUBLICATION DESK</span><h2>作品管理</h2></div><button className="button secondary" onClick={data.reload} disabled={data.loading}><Icon name="refresh"/>刷新作品</button></div><div className="segmented work-filter" aria-label="按发布状态筛选">{['全部','未发布','已发布'].map(i => <button key={i} aria-pressed={filter===i} onClick={() => setFilter(i)}>{i}</button>)}</div>{data.loading && !data.ready && <Loading/>}<Failure error={data.error} retry={data.reload}/>{data.ready && !data.error && !items.length && <Empty title={data.items.length ? `暂无${filter}作品` : '还没有生成作品'} icon="image">{data.items.length ? '可切换发布状态查看其他作品。' : '成功生成的穿搭作品会出现在这里。'}</Empty>}
    <div className="asset-grid">{items.map(item => <article className="asset-card" key={item.id}><button className="asset-picture preview-button" aria-label={`预览大图，${item.title}`} onClick={() => setAction({item,operation:'preview'})}><Photo src={imageUrl(item)} alt={item.title}/><span className="type-label">{item.published?'已发布':'未发布'}</span><span className="zoom-mark"><Icon name="expand"/></span></button><div className="asset-content"><h3>{item.title}</h3>{item.scene && <p className="muted">{item.scene}</p>}<Tags tags={item.tags}/><div className="card-actions"><button className="text-button" onClick={() => setAction({item,operation:'publication'})}>{item.published?'撤回':'发布'}</button><button className="text-button" onClick={() => setAction({item,operation:'edit'})}>编辑</button><button className="text-button danger" onClick={() => setAction({item,operation:'delete'})}>删除</button></div></div></article>)}</div>{action && <OutfitAction {...action} close={() => setAction(null)} done={text=>{setAction(null);notify(text);data.reload();}}/>}</section>;
}
