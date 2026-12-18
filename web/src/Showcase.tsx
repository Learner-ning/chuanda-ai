import { useEffect, useState } from 'react';
import { type Look, useList } from './api';
import { editorials, scenes, features, type Editorial } from './editorial';
import { Lookbook } from './Lookbook';
import { Dialog, Empty, Failure, Footer, Header, Icon, Loading, Photo, Tags } from './ui';
import './showcase.css';

const views = { discover: '发现穿搭', archive: '作品橱窗', saved: '我的收藏', search: '搜索穿搭' };
type View = keyof typeof views;
type Entry = Look | Editorial;
const favoriteKey = 'vitrine:bookmarks:1';

function fromUrl() {
  const params = new URLSearchParams(location.search);
  const scene = params.get('scene') || '', tag = params.get('tag') || '';
  const tab = params.get('view');
  // Old showcase filters refer exclusively to published work.
  const view: View = tab && Object.hasOwn(views, tab) ? tab as View : scene || tag ? 'archive' : 'discover';
  return { view, scene, tag };
}
function readFavorites(): string[] {
  try {
    const data = JSON.parse(localStorage.getItem(favoriteKey) || '[]');
    if (Array.isArray(data)) return data.filter(id => typeof id === 'string');
  } catch { /* Private browsing can disable storage. */ }
  return [];
}
function distinct(values: string[]) { return [...new Set(values.filter(Boolean))]; }

function Credits({ close }: { close: () => void }) {
  return <Dialog title="摄影与素材" onClose={close}>
    <p className="muted">精选特辑与灵感图集使用公开授权的时装摄影。点击图片可查看来源。</p>
    <div className="credits">
      <a href="https://www.pexels.com/photo/a-woman-in-boots-sitting-on-a-chair-28302556/" target="_blank" rel="noreferrer">
        <img src={editorials.at(-1)?.imageUrl} alt=""/><span>格纹西装肖像<small>Nayla Bernardes · Pexels</small></span><Icon name="outside"/>
      </a>
      <div className="credit-links">{[
        ...editorials.slice(0, -1),
        { title: '粉调漫游近景', imageUrl: features[0].detail, credit: 'https://www.pexels.com/photo/2043594/' },
        { title: '亚麻慢调近景', imageUrl: features[2].detail, credit: 'https://www.pexels.com/photo/5886041/' },
        { title: '衣橱', imageUrl: new URL('../assets/wardrobe.webp', import.meta.url).href, credit: 'https://www.pexels.com/photo/5709665/' },
      ].map(item => <a key={item.credit} href={item.credit} target="_blank" rel="noreferrer"><img src={item.imageUrl} alt={item.title}/></a>)}</div>
    </div>
    <div className="licenses">
      <a className="text-link" href="https://www.pexels.com/license/" target="_blank" rel="noreferrer">Pexels 图片许可 ↗</a>
      <a className="text-link" href="https://unsplash.com/license" target="_blank" rel="noreferrer">Unsplash 图片许可 ↗</a>
      <a className="text-link" href={new URL('../assets/bodoni-moda-LICENSE.txt', import.meta.url).href} target="_blank" rel="noreferrer">Bodoni Moda 字体许可 ↗</a>
      <a className="text-link" href={new URL('../assets/caveat-LICENSE.txt', import.meta.url).href} target="_blank" rel="noreferrer">Caveat 字体许可 ↗</a>
    </div>
  </Dialog>;
}

function Lightbox({ items, index, select, close, saved, toggle }: {
  items: Entry[]; index: number; select: (i: number) => void; close: () => void; saved: boolean; toggle: () => void;
}) {
  const item = items[index];
  const move = (step: number) => select((index + step + items.length) % items.length);
  return <Dialog title={item.title} onClose={close} wide onKeyDown={e => {
    if (items.length > 1 && ['ArrowLeft','ArrowRight'].includes(e.key)) {
      e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1);
    }
  }}>
    <div className="spread">
      <div className="lightbox-image"><Photo key={item.id} src={item.imageUrl} alt={item.title} eager/></div>
      <div className="spread-notes" aria-live="polite">
        <p className="eyebrow">{'note' in item ? '穿搭灵感' : '公开作品'}{item.scene && `　/　${item.scene}`}</p>
        {'note' in item && <><p>{item.note}</p><div className="swatches" aria-label="搭配配色">{item.palette.map(color => <span key={color} style={{background: color}} title={color}/>)}</div></>}
        <Tags tags={item.tags}/>
        <button className="button secondary favorite" onClick={toggle} aria-pressed={saved}><Icon name="heart"/>{saved ? '已收藏' : '收藏搭配'}</button>
        {items.length > 1 && <div className="pager"><button className="icon-button" aria-label="上一件" onClick={() => move(-1)}><Icon name="previous"/></button>
          <span>{index + 1} / {items.length}</span><button className="icon-button" aria-label="下一件" onClick={() => move(1)}><Icon name="next"/></button></div>}
      </div>
    </div>
  </Dialog>;
}

export function Showcase() {
  const [{ view, scene, tag }, setRoute] = useState(fromUrl);
  const [query, setQuery] = useState('');
  const [filters, setFilters] = useState(false);
  const [credits, setCredits] = useState(false);
  const [saved, setSaved] = useState(readFavorites);
  const [temporary, setTemporary] = useState(false);
  const [slide, setSlide] = useState<{ items: Entry[]; index: number } | null>(null);
  const archive = useList<Look>('/api/showcase');
  const discover = view === 'discover';
  const all: Entry[] = [...archive.items, ...editorials];
  const bookmarks = all.filter(item => saved.includes(item.id)).sort((a,b) => saved.indexOf(a.id) - saved.indexOf(b.id));
  const pool = { discover: editorials, saved: bookmarks, archive: archive.items, search: all }[view];
  const term = query.trim().toLocaleLowerCase();
  const results = pool.filter(item => (!scene || scene === item.scene) && (!tag || item.tags.includes(tag)) &&
    (view !== 'search' || [item.title, item.scene, ...item.tags].join(' ').toLocaleLowerCase().includes(term)));
  const tags = distinct([tag, ...pool.flatMap(item => item.tags)]);
  const contexts = distinct([scene, ...pool.map(item => item.scene)]);
  const loading = !discover && archive.loading && !archive.ready;
  const hasFilter = !!scene || !!tag || (view === 'search' && !!term);

  useEffect(() => {
    function back() { setRoute(fromUrl()); setSlide(null); setFilters(false); setQuery(''); }
    function sync(e: StorageEvent) { if (e.key === favoriteKey) setSaved(readFavorites()); }
    window.addEventListener('popstate', back);
    window.addEventListener('storage', sync);
    if (location.hash === '#collection') document.getElementById('collection')?.scrollIntoView();
    return () => { window.removeEventListener('popstate', back); window.removeEventListener('storage', sync); };
  }, []);
  useEffect(() => { document.title = `${discover ? '穿搭橱窗' : views[view]} · 橱窗吧`; }, [view, discover]);

  function navigate(next: View, nextScene = '', nextTag = '') {
    const url = new URL(location.href);
    url.hash = '';
    url.search = '';
    if (next !== 'discover' || nextScene || nextTag) url.searchParams.set('view', next);
    if (nextScene) url.searchParams.set('scene', nextScene);
    if (nextTag) url.searchParams.set('tag', nextTag);
    if (view !== next) {
      history.pushState(null, '', url);
      window.scrollTo(0, 0); setQuery(''); setFilters(false);
    } else history.replaceState(null, '', url);
    setRoute({view: next, scene: nextScene, tag: nextTag});
  }
  function clear() { navigate(view); setQuery(''); setFilters(false); }
  function toggle(id: string) {
    const ids = saved.includes(id) ? saved.filter(key => key !== id) : [id, ...saved];
    setSaved(ids);
    // Store IDs only. A withdrawn photo is never copied into browser storage.
    try { localStorage.setItem(favoriteKey, JSON.stringify(ids)); } catch { setTemporary(true); }
  }
  function search() {
    if (view === 'search') document.getElementById('look-search')?.focus();
    else navigate('search');
  }
  return <>
    <Header onSearch={search}><nav className="public-nav" aria-label="橱窗导航">
      {(['discover', 'archive', 'saved'] as const).map(id => <button key={id} aria-current={view === id ? 'page' : undefined} onClick={() => navigate(id)}>
        {id === 'saved' && <Icon name="heart" size={16}/>}{views[id]}{id === 'saved' && bookmarks.length > 0 && <sup>{bookmarks.length}</sup>}
      </button>)}
    </nav></Header>
    <main id="main" className="visitor">
      {discover && <Lookbook open={item => setSlide({ items: editorials, index: editorials.indexOf(item) })}/>}
      <section className={`container collection ${discover ? '' : 'subpage'}`} id="collection" aria-labelledby="collection-title">
        {discover && archive.items.length > 0 && <button className="recent-works" onClick={() => navigate('archive')}>
          <span>{archive.items.slice(0, 3).map(item => <Photo key={item.id} src={item.imageUrl} alt=""/>)}</span>
          <strong>作品橱窗</strong><span>查看 {archive.items.length} 件已发布作品</span><Icon name="next"/>
        </button>}
        <div className="collection-tools">
          {discover ? <h2 id="collection-title">穿搭灵感 <span lang="en">Inspiration</span></h2> : <h1 id="collection-title">{views[view]}</h1>}
          {discover && <div role="group" aria-label="按场景筛选" className="scene-tabs">{['', ...scenes].map(value => <button key={value} aria-pressed={scene === value} onClick={() => navigate(view, value, tag)}>{value || '全部'}</button>)}</div>}
          {pool.length > 0 && <button className="filter-toggle" aria-expanded={filters} aria-controls="extra-filters" onClick={() => setFilters(!filters)}><Icon name="filter" size={17}/>筛选{(tag || (!discover && scene)) && <span/>}</button>}
        </div>
        {view === 'search' && <div className="search-field"><Icon name="search" size={21}/><input id="look-search" aria-label="搜索名称、场景或标签" type="search" placeholder="搜索名称、场景或标签" autoFocus value={query} onChange={e => setQuery(e.target.value)}/></div>}
        {view === 'saved' && <p className="muted">{temporary ? '浏览器未开放本地存储，收藏仅在本次浏览中保留。' : '收藏保存在当前浏览器中。'}</p>}
        {view === 'archive' && <p className="muted">只展示衣橱主人公开发布的作品。</p>}
        {temporary && view !== 'saved' && <p className="muted" role="status">当前浏览器无法保存收藏，刷新后会重置。</p>}
        <div id="extra-filters" className="extra-filters" hidden={!filters}>
          {!discover && <select aria-label="按场景筛选" value={scene} onChange={e => navigate(view, e.target.value, tag)}><option value="">全部场景</option>{contexts.map(s => <option key={s}>{s}</option>)}</select>}
          <select aria-label="按标签筛选" value={tag} onChange={e => navigate(view, scene, e.target.value)}><option value="">全部标签</option>{tags.map(t => <option key={t}>{t}</option>)}</select>
          <button type="button" className="text-button" onClick={clear}>清除筛选</button>
        </div>
        {(!filters && (tag || (!discover && scene))) && <button className="active-filter" onClick={clear}>{[!discover && scene,tag].filter(Boolean).join(' · ')}<Icon name="close" size={15}/></button>}
        {!discover && <Failure error={archive.error} retry={archive.reload}/>}
        {loading && <Loading text="正在翻阅作品…"/>}
        {!loading && !results.length && !(view === 'archive' && archive.error) && <Empty title={hasFilter ? '没有找到符合条件的穿搭' : view === 'saved' ? '还没有收藏的搭配' : '还没有公开作品'} icon={view === 'saved' ? 'heart' : 'image'}>
          {hasFilter ? !filters && <button className="text-button" onClick={clear}>清除筛选</button> : <><p>{view === 'saved' ? '点一下照片上的爱心，把喜欢的搭配收在这里。' : '第一件作品发布前，可以先逛逛精选穿搭。'}</p><button className="button primary" onClick={() => navigate('discover')}>看看穿搭灵感 <Icon name="next"/></button></>}
        </Empty>}
        <div className="look-grid">{results.map((item,index) => <article className="look-card" key={item.id}>
          <button className="open-look" onClick={() => setSlide({items: results, index})} aria-label={`查看大图，${item.title}`}>
            <span className="look-image"><Photo src={item.imageUrl} alt={item.title}/></span>
            <span className="look-info"><strong>{item.title}</strong><small>{item.scene}</small></span>
            <span className="card-tags">{item.tags.map(t => `#${t}`).join('　')}</span>
          </button>
          <button className="favorite icon-button" aria-pressed={saved.includes(item.id)} aria-label={`收藏${item.title}`} onClick={() => toggle(item.id)}><Icon name="heart" size={19}/></button>
        </article>)}</div>
      </section>
    </main>
    <Footer><button className="text-button" aria-label="封面摄影" onClick={() => setCredits(true)}><Icon name="camera" size={16}/> 摄影与素材</button></Footer>
    {credits && <Credits close={() => setCredits(false)}/>}
    {slide && <Lightbox {...slide} close={() => setSlide(null)} select={index => setSlide({...slide, index})}
      saved={saved.includes(slide.items[slide.index].id)} toggle={() => toggle(slide.items[slide.index].id)}/>}
  </>;
}
