import React, { useDeferredValue, useEffect, useRef, useState, type FormEvent } from 'react';
import { jsonBody, libraryUrl, messageOf, request, rowUrl, splitTags, useAction, type GarmentSource, type Kind, type LibraryItem } from './api';
import { compressImage, uploadTypes } from './compress';
import { Confirm, Dialog, Empty, Failure, Icon, Photo, Spark, Tags } from './ui';

export const kindName = { avatar: '形象照', garment: '衣服' };
export const libraryImage = (item: LibraryItem) => item.imageUrl || `${rowUrl(libraryUrl, item.id)}/image`;
const sourceNames = { owned: '已经有的', considering: '想买的' };
const closetPhoto = new URL('../assets/wardrobe.webp', import.meta.url).href;
const flatLay = new URL('../assets/denim.webp', import.meta.url).href;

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
function EditItem({ item, close, saved, onRemove }: { item: LibraryItem; close: () => void; saved: () => void; onRemove: () => void }) {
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
    <fieldset className="form-fields" disabled={action.busy}>
      <div className="edit-name"><Photo src={libraryImage(item)} alt={item.name} eager/><label>名称<input name="name" defaultValue={item.name} required maxLength={120}/></label></div>
      <Details kind={item.kind} item={item}/>
    </fieldset>
    <Failure error={action.error}/><div className="actions"><button type="button" className="text-button danger" onClick={onRemove} disabled={action.busy}>删除照片</button><button type="button" className="button secondary" disabled={action.busy} onClick={close}>返回</button><button className="button primary" disabled={action.busy}>保存修改</button></div>
  </form></Dialog>;
}
function Upload({ initial, source, close, reload, saved }: { initial: Kind; source: GarmentSource; close: () => void; reload: () => void; saved: (text: string) => void }) {
  const [kind, setKind] = useState(initial);
  const [files, setFiles] = useState<File[]>([]);
  const [name, setName] = useState('');
  const [preview, setPreview] = useState('');
  const [dragging, setDragging] = useState(false);
  const [progress, setProgress] = useState('');
  const [failures, setFailures] = useState<string[]>([]);
  const totalSaved = useRef(0);
  const action = useAction();
  function chooseFiles(list: FileList | null) {
    if (action.busy || !list?.length) return;
    const selected = Array.from(list);
    setFiles(selected); setFailures([]); setProgress('');
    setName(selected.length === 1 ? selected[0].name.replace(/\.[^.]+$/, '').slice(0, 120) : '');
  }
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
      <label className={`upload-field ${dragging ? 'dragging' : ''}`}
        onDragOver={e => { e.preventDefault(); setDragging(true); }} onDragLeave={() => setDragging(false)}
        onDrop={e => { e.preventDefault(); setDragging(false); chooseFiles(e.dataTransfer.files); }}>
        <span><Icon name="upload"/>{files.length ? '重新选择照片' : '选择照片'}<span className="drop-hint">或拖放到这里</span></span>
        <small>支持多选 JPEG、PNG、WebP</small>
        <input type="file" aria-label="选择照片" accept={uploadTypes} multiple onChange={e => { chooseFiles(e.target.files); e.target.value = ''; }}/>
      </label>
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

export function Library({ items, reload, notify, toFitting }: {
  items: LibraryItem[]; reload: () => void; notify: (text: string) => void; toFitting: () => void;
}) {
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
  const avatar = items.filter(item => item.kind === 'avatar').length;
  const considering = items.filter(item => item.kind === 'garment' && item.source === 'considering').length;
  const counts = { all: items.length, avatar, considering, owned: items.length - avatar - considering };
  return <>
    {!items.length ? <section className="wardrobe-cover" aria-labelledby="wardrobe-title">
      <div className="wardrobe-intro">
        <p className="eyebrow"><Spark size={15}/> MY WARDROBE</p>
        <h1 id="wardrobe-title">我的衣橱</h1>
        <p>拍下衣服，或存入一张购物截图。<br/>加上自己的形象照，就能去试穿间搭配。</p>
        <div className="cover-actions">
          <button type="button" className="button primary" onClick={() => setUpload('garment')}><Icon name="plus"/>添加照片</button>
          <button type="button" className="button secondary" onClick={() => setUpload('avatar')}><Icon name="camera"/>添加形象照</button>
        </div>
      </div>
      <div className="closet-art" aria-hidden="true"><div className="print"><img src={closetPhoto} alt=""/><span>My closet</span></div><img className="portrait-print" src={flatLay} alt=""/><Spark size={44}/></div>
    </section> : <section className="wardrobe-list" aria-labelledby="library-title">
      <div className="page-heading"><h1 id="library-title">我的衣橱 <i lang="en" aria-hidden="true">Wardrobe</i></h1>
        <div className="cover-actions"><button type="button" className="button secondary to-fit" onClick={toFitting}>进入试穿间 <Icon name="arrow" size={17}/></button>
          <button className="button primary" onClick={() => setUpload(group === 'avatar' ? 'avatar' : 'garment')}><Icon name="plus" size={17}/>添加照片</button></div>
      </div>
      <div className="library-filter"><div className="source-tabs" role="group" aria-label="按来源筛选">{(['all','owned','considering','avatar'] as const).map(value =>
        <button key={value} aria-pressed={group === value} onClick={() => { setGroup(value); if (value === 'avatar') setCategory(''); }}>{value === 'all' ? '全部' : value === 'avatar' ? '形象照' : sourceNames[value]}<span aria-hidden="true">{counts[value]}</span></button>)}</div>
        <div className="library-search">{group !== 'avatar' && <select aria-label="按品类筛选" value={category} onChange={e => setCategory(e.target.value)}><option value="">全部品类</option>{categories.map(value => <option key={value}>{value}</option>)}</select>}
          <label><Icon name="search"/><input type="search" aria-label="搜索衣橱" placeholder="搜索名称、颜色、标签" value={search} onChange={e => setSearch(e.target.value)}/></label></div>
      </div>
      {!result.length ? <Empty title="没有找到符合条件的照片"><button className="text-button" onClick={() => {setGroup('all'); setCategory(''); setSearch('');}}>清除筛选</button></Empty> :
        <div className="asset-grid">{result.map(item => <article key={item.id} className="asset-card">
          <button type="button" className="asset-picture" aria-label={'编辑' + item.name} onClick={() => setEdit(item)}><Photo src={libraryImage(item)} alt={item.name}/>
            <span className="type-label">{item.kind === 'avatar' ? '形象照' : sourceNames[item.source || 'owned']}</span><span className="asset-edit"><Icon name="edit" size={15}/></span></button>
          <div className="asset-content"><h3>{item.name}</h3><p className="muted">{[item.category,item.color,item.season].filter(Boolean).join(' · ')}</p><Tags tags={item.tags}/></div>
        </article>)}</div>}
    </section>}
    {upload && <Upload initial={upload} source={group === 'considering' ? 'considering' : 'owned'} close={() => setUpload(null)} reload={reload} saved={message => { setCategory(''); setSearch(''); setGroup('all'); finish(message); }}/>}
    {edit && <EditItem item={edit} close={() => setEdit(null)} saved={() => finish('衣橱资料已保存。')} onRemove={() => {setRemove(edit); setEdit(null);}}/>}
    {remove && <Confirm title={`删除${kindName[remove.kind]}？`} detail={`将从衣橱移除「${remove.name}」及其图片。`} actionLabel="确认删除" onClose={() => setRemove(null)} busy={deletion.busy} error={deletion.error} onConfirm={() => void deletion.run(async () => { await request(rowUrl(libraryUrl,remove.id), {method:'DELETE'}); finish('照片已删除。'); })}/>}
  </>;
}
