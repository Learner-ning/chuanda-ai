import { useCallback, useState } from 'react';
import { messageOf, useAction, type Kind } from './api';
import { categories, makePiece, useCloset, type Category, type Display, type Piece, type Snapshot } from './closet';
import { uploadTypes } from './compress';
import { ComputerTryOn } from './ComputerTryOn';
import { GarmentOverlay } from './GarmentOverlay';
import { Confirm, Dialog, Empty, Failure, Footer, Header, Icon, Loading, Spark } from './ui';
import './tryon.css';

const example = new URL('../assets/rose-cutout.webp', import.meta.url).href;
type Photo = Display<Piece>;
type Look = Display<Snapshot>;
type Render = () => Promise<Blob>;
const names = { avatar: '人物照', garment: '衣服' };

function Picker({ kind, current, photos, upload, choose, disabled }: {
  kind: Kind; current?: Photo; photos: Photo[]; upload: (files: FileList) => void; choose: (id: string) => void; disabled: boolean;
}) {
  const person = kind === 'avatar';
  const [dragging, setDragging] = useState(false);
  return <div className="try-picker">
    <label className={'try-drop' + (dragging ? ' dragging' : '')} onDragOver={event => {event.preventDefault(); setDragging(true);}}
      onDragLeave={() => setDragging(false)} onDrop={event => {event.preventDefault(); setDragging(false); if (!disabled) upload(event.dataTransfer.files);}}>
      {current ? <img src={current.url} alt={current.name}/> : <Icon name={person ? 'camera' : 'hanger'} size={34}/>}
      <strong><Icon name="plus" size={15}/>{current ? '换一张' : '上传' + names[kind]}</strong>
      <small>{person ? '正面全身照，双臂自然分开' : '白底商品图或购物截图'}</small>
      <input type="file" aria-label={'上传' + names[kind]} accept={uploadTypes} multiple disabled={disabled}
        onChange={event => { if (event.target.files) upload(event.target.files); event.target.value = ''; }}/>
    </label>
    {photos.length > 1 && <div className="try-strip" role="group" aria-label={'选择' + names[kind]}>{photos.map(item =>
      <button key={item.id} aria-label={item.name} title={item.name} aria-pressed={item.id === current?.id} onClick={() => choose(item.id)}><img src={item.url} alt="" loading="lazy"/></button>)}</div>}
  </div>;
}

function Download({ look }: { look: Look }) {
  return <a className="text-link" href={look.url} download={`试穿-${look.created}.${look.image.type === 'image/png' ? 'png' : 'jpg'}`}>下载图片 <Icon name="down" size={14}/></a>;
}

export default function TryOn() {
  const closet = useCloset();
  const action = useAction();
  const deletion = useAction();
  const [selection, setSelection] = useState({avatar: '', garment: ''});
  const [category, setCategory] = useState<Category>('上装');
  const [render, setRender] = useState<Render | null>(null);
  const onReady = useCallback((output: Render | null) => setRender(() => output), []);
  const [ai, setAi] = useState(false);
  const [original, setOriginal] = useState(false);
  const [selectedLook, setSelectedLook] = useState('');
  const [remove, setRemove] = useState<Photo | Look | null>(null);
  const [filter, setFilter] = useState<'all' | 'considering' | 'owned' | 'avatar'>('all');
  const [progress, setProgress] = useState('');
  const people = closet.pieces.filter(item => item.kind === 'avatar');
  const clothes = closet.pieces.filter(item => item.kind === 'garment');
  const person = people.find(item => item.id === selection.avatar) || people[0];
  const garment = clothes.find(item => item.id === selection.garment) || clothes[0];
  const active = garment?.category || category;
  const ready = Boolean(person && garment);
  const visible = closet.pieces.filter(item => filter === 'all' || (filter === 'avatar' ? item.kind === 'avatar' : item.kind === 'garment' && item.owned === (filter === 'owned')));
  function select(kind: Kind, id: string) {
    setSelection(previous => ({ ...previous, [kind]: id }));
    setOriginal(false);
  }
  function upload(kind: Kind, list: FileList) {
    const files = Array.from(list);
    if (!files.length || action.busy) return;
    void action.run(async () => {
      const errors: string[] = [];
      let first = '';
      for (const [i, file] of files.entries()) {
        setProgress(`正在处理 ${i+1} / ${files.length}`);
        try {
          const piece = await makePiece(file, kind, active);
          await closet.put(piece);
          first ||= piece.id;
        } catch (error) { errors.push(`${file.name} · ${messageOf(error)}`); }
      }
      if (first) { select(kind, first); setFilter('all'); }
      setProgress('');
      if (errors.length) throw new Error(errors.join('，'));
    });
  }
  async function save(image: Blob, method: Snapshot['method']) {
    const look: Snapshot = { id: crypto.randomUUID(), kind: 'look', name: garment.name, avatarId: person.id, garmentId: garment.id, method, created: Date.now(), image };
    await closet.put(look);
    setAi(false);
    setSelectedLook(look.id);
  }
  const opened = closet.looks.find(item => item.id === selectedLook);
  function dismiss() { setSelectedLook(''); }
  const before = opened && people.find(item => item.id === opened.avatarId);
  const after = opened && clothes.find(item => item.id === opened.garmentId);
  function backToRoom() { document.getElementById('room')?.scrollIntoView({ block: 'start' }); }
  return <>
    <Header guest><nav className="panel-nav try-nav" aria-label="体验衣橱">
      <a href="#room"><Icon name="studio"/>试衣间</a><a href="#closet"><Icon name="hanger"/>我的衣橱</a><a href="#results"><Icon name="stack"/>试穿记录</a>
    </nav></Header>
    <main id="main" className="container try-main">
      <div className="try-heading" id="room"><h1>我的试衣间 <i lang="en">Fitting room</i></h1><span><Icon name="lock" size={14}/>免登录 · 保存在此浏览器</span></div>
      <Failure error={closet.error}/>
      {!closet.ready && !closet.error && <Loading text="打开本机衣橱…"/>}
      {closet.ready && <>
        <section className={'try-room' + (ready ? ' try-ready' : '')} aria-label="上传和试穿">
          <div className="try-controls">
            <h2>买之前，先试一试。</h2><p className="muted">选一张自己的照片，再放入想试的衣服。</p>
            <div className="try-inputs">
              <Picker kind="avatar" current={person} photos={people} disabled={action.busy} upload={files => upload('avatar', files)} choose={id => select('avatar', id)}/>
              <Picker kind="garment" current={garment} photos={clothes} disabled={action.busy} upload={files => upload('garment', files)} choose={id => select('garment', id)}/>
            </div>
            <div className="try-kinds" role="group" aria-label="试穿品类">{categories.map(value => <button key={value} disabled={action.busy} aria-pressed={value === active} onClick={() => {
              setCategory(value); setOriginal(false);
              if (garment && active !== value) void action.run(() => closet.put({...garment, category: value}));
            }}>{value}</button>)}</div>
            <div role="status" className="try-help">{progress || (ready ? '拖动调整衣服，或换一张图再试。' : '支持多选或拖放 JPG、PNG、WebP，每张最多 32 MB。')}</div>
            <Failure error={action.error}/>
            <div className="try-actions"><button className="button primary" disabled={!ready || action.busy} onClick={() => setAi(true)}><Spark size={18}/>AI 试穿</button>
              <button className="button secondary" disabled={!ready || !render || action.busy || original} onClick={() => render && void action.run(async () => save(await render(), 'manual'))}><Icon name="stack"/>保存试搭</button>
            </div>
            <p className="try-help">AI 试穿需电脑端服务，确认后才向模型发送照片。</p>
          </div>
          <div className="try-preview">
            {ready ? <>
              <div className="try-toggle"><button aria-pressed={!original} onClick={() => setOriginal(false)}>手动试搭</button><button aria-pressed={original} onClick={() => setOriginal(true)}>查看原图</button></div>
              <div hidden={original}><GarmentOverlay avatar={person.url} garment={garment.url} category={active} onReady={onReady} key={person.id+garment.id+active}/></div>
              {original && <div className="overlay-preview"><img src={person.url} alt="人物原图"/></div>}
            </> : <div className="try-example">
              <span className="eyebrow"><Spark size={16}/>{person ? '我的人物照' : '穿搭示例'}</span>
              {person ? <img className="try-person" src={person.url} alt="人物原图"/> : <><span className="try-script" lang="en">Try it on</span><img className="try-model" src={example} alt="粉色外套穿搭示例"/><Spark size={42}/></>}
              <span className="try-hint">{person ? '再选一件想试的衣服' : garment ? '再上传一张你的人物照' : '上传两张图，在这里看效果'}</span>
            </div>}
          </div>
        </section>
        <section id="closet" className="try-section"><h2>我的衣橱 <small>{closet.pieces.length}</small></h2>
          <div className="try-filters">{(['all','considering','owned','avatar'] as const).map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{{ all:'全部', considering:'想买的', owned:'已有的', avatar:'人物照' }[value]}</button>)}</div>
          {visible.length === 0 ? <Empty title={closet.pieces.length ? '这个分类里还没有照片' : '从第一件想买的衣服开始'}><button className="text-button" onClick={backToRoom}>去上传 <Icon name="up"/></button></Empty> :
            <div className="try-grid">{visible.map(item => <article key={item.id}>
              <button className="try-photo" aria-label={'试用' + item.name} aria-pressed={item.id === person?.id || item.id === garment?.id} onClick={() => {select(item.kind,item.id);backToRoom();}}>
                <img src={item.url} alt={item.name} loading="lazy"/><span>{item.kind === 'avatar' ? '人物照' : item.category}</span>
              </button>
              <h3 title={item.name}>{item.name}</h3>
              <div>{item.kind === 'garment' ? <button className="text-button" disabled={action.busy} onClick={() => void action.run(() => closet.put({...item, owned: !item.owned}))}>{item.owned ? '已有的' : '想买的'} <Icon name="refresh" size={13}/></button> : <span>本机照片</span>}
                <button className="text-button" aria-label={'删除' + item.name} onClick={() => setRemove(item)}>删除</button></div>
            </article>)}</div>}
        </section>
        <section id="results" className="try-section"><h2>试穿记录 <small>{closet.looks.length}</small></h2>
          {!closet.looks.length ? <Empty icon="stack" title="保存试搭后，就能在这里比较不同造型"/> : <div className="try-grid">{closet.looks.map(item => <article key={item.id}>
            <button className="try-photo" aria-label={'查看试穿' + item.name} onClick={() => setSelectedLook(item.id)}><img src={item.url} alt={item.name} loading="lazy"/><span>{item.method === 'ai' ? 'AI 试穿' : '手动试搭'}</span></button>
            <h3>{item.name}</h3><div><Download look={item}/><button className="text-button" aria-label={'删除记录' + item.name} onClick={() => setRemove(item)}>删除</button></div>
          </article>)}</div>}
        </section>
        <p className="muted try-policy">照片和记录仅保存在此设备的当前浏览器中。同一浏览器的使用者可以看到，清除网站数据后会丢失。请及时下载需要保留的图片。</p>
      </>}
    </main><Footer/>
    {ai && ready && <ComputerTryOn avatar={person} garment={garment} close={() => setAi(false)} done={image => save(image, 'ai')}/>}
    {opened && <Dialog title={opened.method === 'ai' ? 'AI 试穿 · 已保存' : '手动试搭 · 已保存'} wide onClose={dismiss}>
      <div className="try-compare">{before && <figure><img src={before.url} alt="试穿前"/><figcaption>原图</figcaption></figure>}<figure><img src={opened.url} alt="试穿后"/><figcaption>试穿效果</figcaption></figure></div>
      <p className="muted">仅供比较款式和颜色，实际尺码请对照商品尺寸表。</p>
      <div className="actions"><Download look={opened}/>{before && after && <button className="button secondary" onClick={() => {setSelection({ avatar:before.id, garment:after.id });setOriginal(false);dismiss();backToRoom();}}>复用搭配</button>}
        <button className="button primary" onClick={dismiss}>完成</button></div>
    </Dialog>}
    {remove && <Confirm title="从本机删除？" detail={`将删除「${remove.name}」${remove.kind === 'look' ? '这张试穿图，原照片仍保留。' : '的原照片。已保存的试穿图会保留，仍可单独删除。'}`} actionLabel="确认删除" busy={deletion.busy} error={deletion.error} onClose={() => setRemove(null)} onConfirm={() => void deletion.run(async () => { await closet.remove(remove.id); setRemove(null);setOriginal(false); })}/>}
  </>;
}
