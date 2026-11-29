import React, {useEffect, useRef, useState, type FormEvent} from 'react';
import {jsonBody, libraryUrl, messageOf, request, rowUrl, splitTags, useAction, type Kind, type LibraryItem} from './api';
import {compressImage, uploadTypes} from './compress';
import {Confirm, Dialog, Empty, Failure, Icon, Photo, Tags} from './ui';

export const kindName = {avatar: '人物', garment: '衣物'};
export const libraryImage = (item: LibraryItem) => item.imageUrl || `${rowUrl(libraryUrl, item.id)}/image`;

function ItemForm({item, close, saved}: {item?: LibraryItem; close: () => void; saved: () => void}) {
  const [kind, setKind] = useState<Kind>(item?.kind || 'garment');
  const [name, setName] = useState(item?.name || '');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [processing, setProcessing] = useState(false);
  const [fileError, setFileError] = useState('');
  const selection = useRef(0);
  const save = useAction();
  useEffect(() => () => { selection.current++; }, []);
  useEffect(() => {
    if (!file) { setPreview(''); return; }
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);
  async function selectFile(original?: File) {
    const generation = ++selection.current;
    setFile(null); setFileError(''); setProcessing(Boolean(original));
    if (!original) return;
    try {
      const result = await compressImage(original);
      if (generation !== selection.current) return;
      setFile(result);
      setName(value => value || original.name.replace(/\.[^.]+$/, ''));
    } catch (err) { if (generation === selection.current) setFileError(messageOf(err)); }
    finally { if (generation === selection.current) setProcessing(false); }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void save.run(async () => {
      if (!name.trim()) throw new Error('请填写素材名称。');
      const metadata = {name: name.trim(), category: String(data.get('category') || '').trim(), color: String(data.get('color') || '').trim(), season: String(data.get('season') || '').trim(), tags: splitTags(String(data.get('tags') || ''))};
      if (item) await request(rowUrl(libraryUrl, item.id), jsonBody('PATCH', metadata));
      else {
        if (!file || processing || file.size > 2*1024*1024 || file.type !== 'image/jpeg') throw new Error('请先选择并处理一张图片。');
        data.set('image', file); data.set('kind', kind); data.set('name', metadata.name);
        data.set('category', metadata.category); data.set('season', metadata.season); data.set('color', metadata.color); data.set('tags', metadata.tags.join(','));
        await request(libraryUrl, {method:'POST', body:data});
      }
      saved();
    });
  }
  return <Dialog title={item ? '编辑素材' : '上传素材'} onClose={close} busy={save.busy}><form onSubmit={submit}><fieldset className="form-fields" disabled={save.busy}>
    {!item && <><label className="upload-field"><span><Icon name="upload"/>选择图片</span><small>JPEG、PNG 或 WebP，自动转为最长边 1280 像素以内、≤ 2 MiB 的 JPEG。</small><input type="file" accept={uploadTypes} onChange={e => void selectFile(e.target.files?.[0])}/></label>{processing && <p role="status" className="muted">正在本机压缩图片…</p>}{preview && file && <div className="file-preview"><img src={preview} alt="上传预览"/><span>待上传 JPEG · {Math.ceil(file.size/1024)} KiB</span></div>}<Failure error={fileError}/><label>素材类型<select value={kind} onChange={e => setKind(e.target.value as Kind)}><option value="garment">衣物</option><option value="avatar">人物</option></select></label></>}
    <label>名称<input name="name" value={name} onChange={e => setName(e.target.value)} required autoComplete="off" placeholder={kind === 'avatar' ? '例如，自然光半身像' : '例如，烟灰色羊毛外套'}/></label>
    <div className="field-pair"><label>品类<input name="category" defaultValue={item?.category} placeholder="例如，外套"/></label><label>颜色<input name="color" defaultValue={item?.color} placeholder="例如，烟灰色"/></label></div>
    <label>季节<input name="season" defaultValue={item?.season} placeholder="例如，秋冬"/></label><label>标签<input name="tags" defaultValue={item?.tags?.join('，')} placeholder="多个标签以逗号分隔"/></label>
    </fieldset><Failure error={save.error}/><div className="actions"><button type="button" className="button secondary" disabled={save.busy} onClick={close}>返回</button><button className="button primary" disabled={save.busy || (!item && (processing || !file))}>{save.busy ? '保存中…' : item ? '保存修改' : '上传素材'}</button></div></form></Dialog>;
}
function DeleteItem({item, close, saved}: {item:LibraryItem; close:()=>void; saved:()=>void}) {
  const action = useAction();
  return <Confirm title="删除素材？" detail={`将从衣橱移除「${item.name}」及其图片。`} actionLabel="确认删除" onClose={close} busy={action.busy} error={action.error} onConfirm={() => void action.run(async () => {await request(rowUrl(libraryUrl,item.id),{method:'DELETE'}); saved();})}/>;
}
export function Library({items, reload, notify}: {items:LibraryItem[]; reload:()=>void; notify:(text:string)=>void}) {
  const [kind, setKind] = useState<Kind | ''>('');
  const [search, setSearch] = useState('');
  const [editor, setEditor] = useState<LibraryItem | 'new' | null>(null);
  const [remove, setRemove] = useState<LibraryItem | null>(null);
  const result = items.filter(item => (!kind || item.kind === kind) && [item.name,item.category,item.color,item.season,...(item.tags || [])].join(' ').toLocaleLowerCase().includes(search.trim().toLocaleLowerCase()));
  function finish(text: string) {setEditor(null); setRemove(null); reload(); notify(text);}
  return <section aria-labelledby="library-title"><div className="section-title"><div><span className="eyebrow">PRIVATE LIBRARY</span><h2 id="library-title">素材衣橱</h2></div><button className="button primary" onClick={() => setEditor('new')}><Icon name="plus"/>上传素材</button></div><div className="library-filter"><div className="segmented" aria-label="筛选素材类型">{(['','avatar','garment'] as const).map(value => <button key={value} aria-pressed={kind===value} onClick={() => setKind(value)}>{value ? kindName[value] : '全部'}</button>)}</div><input type="search" aria-label="搜索衣橱素材" placeholder="搜索名称、类别、标签…" value={search} onChange={e => setSearch(e.target.value)}/></div>
    {!result.length ? <Empty title={items.length ? '没有匹配的素材' : '衣橱里还没有素材'}>{items.length ? '可以更换类型或搜索词。' : '上传人物参考图和衣物图，即可在创作台搭配生成。'}</Empty> : <div className="asset-grid">{result.map(item => <article key={item.id} className="asset-card"><div className="asset-picture"><Photo src={libraryImage(item)} alt={item.name}/><span className="type-label">{kindName[item.kind]}</span></div><div className="asset-content"><h3>{item.name}</h3><p className="muted">{[item.category,item.color,item.season].filter(Boolean).join(' · ')}</p><Tags tags={item.tags}/><div className="card-actions"><button className="text-button" onClick={() => setEditor(item)}>编辑</button><button className="text-button danger" onClick={() => setRemove(item)}>删除</button></div></div></article>)}</div>}
    {editor && <ItemForm item={editor==='new' ? undefined : editor} close={() => setEditor(null)} saved={() => finish(editor==='new' ? '素材已上传。' : '素材资料已保存。')}/>}{remove && <DeleteItem item={remove} close={() => setRemove(null)} saved={() => finish('素材已删除。')}/>}</section>;
}
