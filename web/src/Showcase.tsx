import React, { useState } from 'react';
import { type Look, useList } from './api';
import { Dialog, Empty, Failure, Icon, Loading, Photo, Tags } from './ui';

const portrait = new URL('../assets/editorial-portrait.jpg', import.meta.url).href;
const portraitCredit = 'https://www.pexels.com/photo/a-woman-in-boots-sitting-on-a-chair-28302556/';

function Cover() {
  const [credits, setCredits] = useState(false);
  return <>
    <section className="cover" aria-labelledby="cover-title">
      <figure className="cover-portrait"><img src={portrait} alt="格纹西装与黑色长靴的坐姿时装摄影" width="1050" height="1575" fetchPriority="high"/></figure>
      <div className="cover-text"><h1 id="cover-title">穿搭橱窗</h1><a className="button cover-link" href="#collection">浏览作品 <Icon name="down" size={16}/></a></div>
      <button className="credit-link" onClick={() => setCredits(true)}>封面摄影 <Icon name="info" size={13}/></button>
    </section>
    {credits && <Dialog title="封面摄影" onClose={() => setCredits(false)}>
      <div className="credits"><a href={portraitCredit} target="_blank" rel="noreferrer"><img src={portrait} alt=""/><span>格纹西装肖像<small>Nayla Bernardes · Pexels</small></span><Icon name="outside"/></a></div>
      <a className="text-link" href="https://www.pexels.com/license/" target="_blank" rel="noreferrer">查看 Pexels 图片许可 ↗</a>
    </Dialog>}
  </>;
}
function initialFilter(name: string) { return new URLSearchParams(window.location.search).get(name) || ''; }
function options(values: string[], selected: string) { return [...new Set([...values, selected].filter(Boolean))].sort((a,b) => a.localeCompare(b, 'zh-CN')); }

export function Showcase() {
  const [scene, setScene] = useState(() => initialFilter('scene'));
  const [tag, setTag] = useState(() => initialFilter('tag'));
  const [selected, setSelected] = useState<string | null>(null);
  const all = useList<Look>('/api/showcase');
  const query = new URLSearchParams();
  if (scene) query.set('scene', scene);
  if (tag) query.set('tag', tag);
  const filtered = useList<Look>(query.size ? `/api/showcase?${query}` : null);
  const result = query.size ? filtered : all;
  const scenes = options(all.items.map(item => item.scene), scene);
  const tags = options(all.items.flatMap(item => item.tags || []), tag);
  const index = result.items.findIndex(item => item.id === selected);
  const look = result.items[index];
  function filter(nextScene: string, nextTag: string) {
    setScene(nextScene); setTag(nextTag); setSelected(null);
    const url = new URL(window.location.href);
    if (nextScene) url.searchParams.set('scene', nextScene); else url.searchParams.delete('scene');
    if (nextTag) url.searchParams.set('tag', nextTag); else url.searchParams.delete('tag');
    window.history.replaceState(null, '', url);
  }
  const move = (offset: number) => setSelected(result.items[(index + offset + result.items.length) % result.items.length].id);
  return <main id="main" className="container visitor"><Cover/><section id="collection" className="collection" aria-labelledby="collection-title"><div className="section-title"><div><h2 id="collection-title">作品档案</h2></div>{result.ready && !result.error && <span className="collection-count" aria-live="polite"><b>{result.items.length}</b> 件作品</span>}</div><div className="filter-bar"><span className="filter-intro"><Icon name="filter"/>筛选</span><label className="filter-select"><span className="sr-only">按场景筛选</span><select value={scene} onChange={e => filter(e.target.value, tag)}><option value="">全部场景</option>{scenes.map(s => <option key={s}>{s}</option>)}</select></label><label className="filter-select"><span className="sr-only">按标签筛选</span><select value={tag} onChange={e => filter(scene, e.target.value)}><option value="">全部标签</option>{tags.map(s => <option key={s}>{s}</option>)}</select></label>{query.size > 0 && <button type="button" className="text-button" onClick={() => filter('', '')}>清除筛选</button>}</div>
    {query.size > 0 && all.error && <Failure error={`筛选选项加载失败。${all.error}`} retry={all.reload}/>}
    {result.loading && <Loading text="正在取阅作品…"/>}{result.error && <Failure error={result.error} retry={result.reload}/>}
    {!result.loading && !result.error && !result.items.length && <Empty title={query.size ? '没有符合筛选的作品' : '等待第一件作品上窗'} icon="image">{query.size ? <button className="text-button" onClick={() => filter('', '')}>查看全部作品</button> : '工作室发布作品后，就可以在这里翻阅。'}</Empty>}
    {!result.error && result.items.length > 0 && <div className="look-grid">{result.items.map(item => <button className="look-card" key={item.id} onClick={() => setSelected(item.id)} aria-label={`查看大图，${item.title}`}><span className="look-image"><Photo src={item.imageUrl} alt={item.title}/><span className="zoom-mark"><Icon name="expand"/></span></span><span className="look-info"><strong>{item.title}</strong>{item.scene && <small>{item.scene}</small>}</span>{item.tags?.length > 0 && <span className="card-tags">{item.tags.map(t => `#${t}`).join('  ')}</span>}</button>)}</div>}
  </section>{look && <Dialog title={look.title} onClose={() => setSelected(null)} wide onKeyDown={e => { if (result.items.length > 1 && ['ArrowLeft', 'ArrowRight'].includes(e.key)) { e.preventDefault(); move(e.key === 'ArrowLeft' ? -1 : 1); } }}><div className="lightbox"><div className="lightbox-image"><Photo src={look.imageUrl} alt={look.title} eager/></div><div className="lightbox-meta"><div>{look.scene && <p>{look.scene}</p>}<Tags tags={look.tags}/></div>{result.items.length > 1 && <div className="pager"><button className="icon-button" aria-label="上一件" onClick={() => move(-1)}><Icon name="left"/></button><span>{index+1} / {result.items.length}</span><button className="icon-button" aria-label="下一件" onClick={() => move(1)}><Icon name="right"/></button></div>}</div></div></Dialog>}</main>;
}
