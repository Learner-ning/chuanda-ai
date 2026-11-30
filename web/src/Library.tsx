import React, { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react';
import { jsonBody, libraryUrl, messageOf, request, rowUrl, splitTags, useAction, type GarmentSource, type Kind, type LibraryItem } from './api';
import { compressImage, uploadTypes } from './compress';
import { Confirm, Dialog, Empty, Failure, Icon, Photo, Tags } from './ui';

export const kindName = { avatar: '形象照', garment: '衣服' };
export const libraryImage = (item: LibraryItem) => item.imageUrl || `${rowUrl(libraryUrl, item.id)}/image`;
const sourceNames = { owned: '已经有的', considering: '想买的' };
const clothPhoto = new URL('../assets/editorial-texture.jpg', import.meta.url).href;
const portraitPhoto = new URL('../assets/editorial-portrait.jpg', import.meta.url).href;

function Details({ kind, item, source = 'owned' }: { kind: Kind; item?: LibraryItem; source?: GarmentSource }) {
  return <>
    {kind === 'garment' && <label>这件衣服<select name="source" defaultValue={item?.source || source}>
      <option value="owned">已经有的</option><option value="considering">想买的</option>
    </select></label>}
    <div className="field-pair"><label>品类<input name="category" defaultValue={item?.category} list={kind === 'garment' ? 'garment-categories' : undefined} maxLength={80} placeholder={kind === 'garment' ? '选择或输入品类' : '例如，全身照'}/></label>
      <label>颜色<input name="color" defaultValue={item?.color} maxLength={80} placeholder="例如，米白"/></label></div>
    <datalist id="garment-categories">{['上装','下装','连衣裙','外套'].map(name => <option key={name}>{name}</option>)}</datalist>
    <div className="field-pair"><label>季节<input name="season" defaultValue={item?.season} maxLength={80} placeholder="例如，春秋"/></label>
      <label>标签<input name="tags" defaultValue={item?.tags.join('，')} placeholder="用逗号分隔"/></label></div>
  </>;
}
function details(form: HTMLFormElement) {
  const data = new FormData(form);
  const value = (key: string) => String(data.get(key) || '').trim();
  return { category: value('category'), color: value('color'), season: value('season'), tags: splitTags(value('tags')), source: value('source') || 'owned' };
}
function EditItem({ item, close, saved }: { item: LibraryItem; close: () => void; saved: () => void }) {
  const action = useAction();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const name = String(new FormData(form).get('name') || '').trim();
    void action.run(async () => {
      if (!name) throw new Error('请填写名称。');
      await request(rowUrl(libraryUrl, item.id), jsonBody('PATCH', { name, ...details(form) })); saved();
    });
  }
  return <Dialog title={`编辑${kindName[item.kind]}`} onClose={close} busy={action.busy}><form onSubmit={submit}>
    <fieldset className="form-fields" disabled={action.busy}><label>名称<input name="name" defaultValue={item.name} required maxLength={120}/></label><Details kind={item.kind} item={item}/></fieldset>
    <Failure error={action.error}/><div className="actions"><button type="button" className="button secondary" disabled={action.busy} onClick={close}>返回</button><button className="button primary" disabled={action.busy}>保存修改</button></div>
  </form></Dialog>;
}
function Upload({ initial, source, close, reload, saved }: { initial: Kind; source: GarmentSource; close: () => void; reload: () => void; saved: (text: string) => void }) {
  const [kind, setKind] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState('');
  const [progress, setProgress] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  const totalSaved = useRef(0);
  const action = useAction();
  useEffect(() => {
    if (files.length !== 1) { setPreview(''); return; }
    const url = URL.createObjectURL(files[0]); setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [files]);
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const metadata = details(event.currentTarget);
    void action.run(async () => {
      if (!files.length) throw new Error('请先选择照片。');
      const failed: File[] = [], errors: string[] = [];
      setFailures([]);
      for (const [index, original] of files.entries()) {
        setProgress(`正在整理第 ${index + 1} / ${files.length} 张`);
        try {
          const data = new FormData();
          const image = await compressImage(original);
          const title = files.length === 1 && name.trim() ? name.trim() : original.name.replace(/\.[^.]+$/, '').slice(0, 120);
          data.set('image', image); data.set('kind', kind); data.set('name', title || kindName[kind]);
          data.set('category', metadata.category); data.set('source', metadata.source); data.set('color', metadata.color);
          data.set('season', metadata.season); data.set('tags', metadata.tags.join(','));
          await request(libraryUrl, { method: 'POST', body: data });
        } catch (error) { failed.push(original); errors.push(`${original.name}：${messageOf(error)}`); }
      }
      const count = files.length - failed.length;
      totalSaved.current += count;
      if (failed.length) {
        setFiles(failed); setFailures(errors);
        if (count) reload();
        setProgress(`已入库 ${totalSaved.current} 张，还有 ${failed.length} 张待处理。`);
      } else saved(`已将 ${totalSaved.current} 张照片放进衣橱。`);
    });
  }
  return <Dialog title={kind === 'garment' ? '添加衣服' : '添加形象照'} onClose={close} busy={action.busy}><form onSubmit={submit}>
    <fieldset className="form-fields" disabled={action.busy}>
      <label>照片类型<select value={kind} onChange={e => setKind(e.target.value as Kind)}><option value="garment">衣服或购物截图</option><option value="avatar">我的形象照</option></select></label>
      <label className="upload-field"><span><Icon name="upload"/>选择照片</span><small>支持多选 JPEG、PNG、WebP。照片会逐张压缩入库。</small>
        <input type="file" accept={uploadTypes} multiple onChange={event => {
          const selected = Array.from(event.target.files || []); setFiles(selected); setFailures([]); setProgress('');
          setName(selected.length === 1 ? selected[0].name.replace(/\.[^.]+$/, '').slice(0, 120) : '');
        }}/></label>
      {files.length === 1 && <><div className="file-preview">{preview && <img src={preview} alt="待上传照片"/>}<span>{files[0].name}</span></div><label>名称<input value={name} maxLength={120} onChange={event => setName(event.target.value)} placeholder="给照片起个名字"/></label></>}
      {files.length > 1 && <p className="muted">已选 {files.length} 张。每张用文件名命名，下面填写的信息应用到这批照片。</p>}
      <Details kind={kind} source={source}/>
    </fieldset>
    {progress && <p className="upload-progress" role="status">{progress}</p>}
    {failures.length > 0 && <div className="error-box" role="alert"><ul>{failures.map((error, index) => <li key={index}>{error}</li>)}</ul></div>}
    <Failure error={action.error}/><div className="actions"><button type="button" className="button secondary" disabled={action.busy} onClick={close}>返回</button>
      <button className="button primary" disabled={action.busy || !files.length}>{action.busy ? '入库中…' : failures.length ? '重试剩余照片' : '放进衣橱'}</button></div>
  </form></Dialog>;
}
function FirstItems({ add }: { add: (kind: Kind) => void }) {
  return <div className="first-items">{([
    ['garment', clothPhoto, '添加第一件衣服', '拍一张已有的衣服，或选一张想买的衣服截图。'],
    ['avatar', portraitPhoto, '添加一张形象照', '选自己的照片，搭配时就能放在一起看。'],
  ] as const).map(([kind, image, title, hint]) => <button key={kind} className="first-item" onClick={() => add(kind)}>
    <span className="first-item-image"><img src={image} alt=""/><small>示例照片</small></span><span className="first-item-copy"><strong>{title}</strong><small>{hint}</small><Icon name="arrow"/></span>
  </button>)}</div>;
}
export function Library({ items, reload, notify }: { items: LibraryItem[]; reload: () => void; notify: (text: string) => void }) {
  const [group, setGroup] = useState<'all' | GarmentSource | 'avatar'>('all');
  const [category, setCategory] = useState('');
  const [search, setSearch] = useState('');
  const [upload, setUpload] = useState<Kind | null>(null);
  const [edit, setEdit] = useState<LibraryItem | null>(null);
  const [remove, setRemove] = useState<LibraryItem | null>(null);
  const deletion = useAction();
  const term = useDeferredValue(search).trim().toLocaleLowerCase();
  const categories = [...new Set(items.filter(i => i.kind === 'garment').map(i => i.category).filter(Boolean))].sort((a,b) => a.localeCompare(b,'zh-CN'));
  const result = items.filter(item => {
    const matchesGroup = group === 'all' || (group === 'avatar' ? item.kind === 'avatar' : item.kind === 'garment' && (item.source || 'owned') === group);
    return matchesGroup && (!category || (item.kind === 'garment' && item.category === category)) && [item.name, item.category, item.color, item.season, ...item.tags].join(' ').toLocaleLowerCase().includes(term);
  });
  function finish(text: string) { setEdit(null); setUpload(null); setRemove(null); reload(); notify(text); }
  return <section aria-labelledby="library-title">
    <div className="section-title"><h2 id="library-title">衣橱清单</h2><button className="button primary" onClick={() => setUpload(group === 'avatar' ? 'avatar' : 'garment')}><Icon name="plus"/>添加照片</button></div>
    <div className="library-filter"><div className="segmented" aria-label="按来源筛选">{(['all','owned','considering','avatar'] as const).map(value =>
      <button key={value} aria-pressed={group === value} onClick={() => { setGroup(value); if (value === 'avatar') setCategory(''); }}>{value === 'all' ? '全部' : value === 'avatar' ? '形象照' : sourceNames[value]}</button>)}</div>
      <div className="library-search">{group !== 'avatar' && <select aria-label="按品类筛选" value={category} onChange={e => setCategory(e.target.value)}><option value="">全部品类</option>{categories.map(value => <option key={value}>{value}</option>)}</select>}
      <input type="search" aria-label="搜索衣橱" placeholder="搜索名称、颜色、标签…" value={search} onChange={e => setSearch(e.target.value)}/></div></div>
    {!items.length ? <FirstItems add={setUpload}/> : !result.length ? <Empty title="没有找到符合条件的照片"><button className="text-button" onClick={() => {setGroup('all'); setCategory(''); setSearch('');}}>清除筛选</button></Empty> :
      <div className="asset-grid">{result.map(item => <article key={item.id} className="asset-card"><div className="asset-picture"><Photo src={libraryImage(item)} alt={item.name}/><span className="type-label">{item.kind === 'avatar' ? '形象照' : sourceNames[item.source || 'owned']}</span></div>
        <div className="asset-content"><h3>{item.name}</h3><p className="muted">{[item.category,item.color,item.season].filter(Boolean).join(' · ')}</p><Tags tags={item.tags}/><div className="card-actions"><button className="text-button" onClick={() => setEdit(item)}>编辑</button><button className="text-button danger" onClick={() => setRemove(item)}>删除</button></div></div></article>)}</div>}
    {upload && <Upload initial={upload} source={group === 'considering' ? 'considering' : 'owned'} close={() => setUpload(null)} reload={reload} saved={message => { setCategory(''); setSearch(''); setGroup('all'); finish(message); }}/>}
    {edit && <EditItem item={edit} close={() => setEdit(null)} saved={() => finish('衣橱资料已保存。')}/>}
    {remove && <Confirm title={`删除${kindName[remove.kind]}？`} detail={`将从衣橱移除「${remove.name}」及其图片。`} actionLabel="确认删除" onClose={() => setRemove(null)} busy={deletion.busy} error={deletion.error} onConfirm={() => void deletion.run(async () => { await request(rowUrl(libraryUrl,remove.id), {method:'DELETE'}); finish('照片已删除。'); })}/>}
  </section>;
}
