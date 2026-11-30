import React, { lazy, Suspense, useEffect, useState } from 'react';
import { libraryUrl, useList, type LibraryItem } from './api';
import { Empty, Failure, Footer, Header, Icon, Loading } from './ui';
import { Library } from './Library';
import { Fitting, SavedLooks, type Recipe } from './Fitting';
import { Jobs } from './Generate';
import { Outfits } from './Outfits';

const Showcase = lazy(() => import('./Showcase').then(module => ({ default: module.Showcase })));

const tabs = [
  { id: 'library', label: '衣橱', icon: 'hanger' },
  { id: 'fitting', label: '试穿间', icon: 'studio' },
  { id: 'looks', label: '我的搭配', icon: 'stack' },
] as const;
type Panel = typeof tabs[number]['id'] | 'outfits' | 'jobs';
function readPanel(): Panel {
  switch (location.hash.slice(1)) {
    case 'create': case 'fitting': return 'fitting';
    case 'looks': return 'looks';
    case 'outfits': return 'outfits';
    case 'jobs': return 'jobs';
    default: return 'library';
  }
}

export default function Studio() {
  const [denied, setDenied] = useState(false);
  const [panel, setPanel] = useState<Panel>(readPanel);
  const [notice, setNotice] = useState('');
  const [recipe, setRecipe] = useState<Recipe | null>(null);
  const library = useList<LibraryItem>(denied ? null : libraryUrl);
  useEffect(() => {
    const deny = () => { setDenied(true); setNotice(''); };
    const navigate = () => { setPanel(readPanel()); setNotice(''); };
    window.addEventListener('studio-access-denied', deny);
    window.addEventListener('hashchange', navigate);
    return () => {
      window.removeEventListener('studio-access-denied', deny);
      window.removeEventListener('hashchange', navigate);
    };
  }, []);
  useEffect(() => {
    const title = { library: '我的衣橱', fitting: '试穿间', looks: '我的搭配', outfits: '过往作品', jobs: '生成记录' }[panel];
    document.title = `${title} · 橱窗吧`;
  }, [panel]);
  function select(next: Panel, message = '') {
    if (next !== panel) window.history.pushState(null, '', `#${next}`);
    setPanel(next);
    setNotice(message);
  }
  const unconfigured = !library.ready && /尚未配置/.test(library.error);
  // Public visitors never get a dead end: no private access means the showcase.
  if (denied && !library.ready) {
    document.title = '穿搭橱窗 · 橱窗吧';
    return <div id="top"><Header studio={false}/><Suspense fallback={<main id="main" className="container"><Loading text="正在打开橱窗…"/></main>}><Showcase/></Suspense><Footer/></div>;
  }
  return <div id="top"><Header studio/><main id="main" className="container studio personal">
    <div className="studio-intro"><div>
      <h1>我的衣橱</h1><p>收好自己的衣服，也试试正在考虑入手的那一件。</p>
    </div>{library.ready && <div className="wardrobe-tally" aria-label="衣橱数量">
      <span><b>{library.items.filter(i => i.kind === 'garment' && i.source !== 'considering').length}</b> 已有单品</span>
      <span><b>{library.items.filter(i => i.kind === 'garment' && i.source === 'considering').length}</b> 想买单品</span>
      <span><b>{library.items.filter(i => i.kind === 'avatar').length}</b> 形象照</span>
    </div>}</div>
    {unconfigured ? <Empty icon="lock" title="这个地址还没有开放私人衣橱"><p>在自己的电脑上启动项目，就可以整理衣服。</p><p><a href="/showcase" className="text-link">查看已公开的橱窗</a></p></Empty> : <>
      {!library.ready && library.loading && <Loading text="正在打开衣橱…"/>}
      <Failure error={library.error} retry={library.reload}/>
      {library.ready && <>
        <nav className="panel-nav" aria-label="个人衣橱">{tabs.map(tab => <a key={tab.id} href={`#${tab.id}`}
          aria-current={panel === tab.id ? 'page' : undefined} onClick={event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault(); select(tab.id);
          }}><Icon name={tab.icon}/>{tab.label}</a>)}</nav>
        <div aria-live="polite">{notice && <div className="success-box"><Icon name="check"/><span>{notice}</span><button className="icon-button" aria-label="关闭提示" onClick={() => setNotice('')}><Icon name="close" size={14}/></button></div>}</div>
        <div className="studio-panel" key={panel}>
          {panel === 'library' && <Library items={library.items} reload={library.reload} notify={setNotice}/>}
          {panel === 'fitting' && <Fitting items={library.items} initial={recipe} toLibrary={() => select('library')} onSaved={() => { setRecipe(null); select('looks', '已存到我的搭配。'); }}/>}
          {panel === 'looks' && <SavedLooks items={library.items} onReuse={item => { setRecipe(item); select('fitting'); }} toFitting={() => { setRecipe(null); select('fitting'); }}/>}
          {panel === 'jobs' && <Jobs notify={setNotice}/>}
          {panel === 'outfits' && <Outfits notify={setNotice}/>}
        </div>
        <div className="archive-links"><a href="/showcase">查看橱窗 <Icon name="outside" size={13}/></a><a href="#outfits">过往生成作品</a><a href="#jobs">生成记录</a></div>
      </>}
    </>}
  </main><Footer/></div>;
}
