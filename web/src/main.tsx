import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './style.css';
import { Empty, Loading } from './ui';
import { Showcase } from './Showcase';

const Studio = lazy(() => import('./Studio'));
const TryOn = lazy(() => import('./TryOn'));
const path = window.location.pathname.replace(/\/+$/, '') || '/';
// Preserve local start-up and bookmarked wardrobe links. The public homepage
// never needs to probe an Access-protected endpoint before displaying photos.
const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const studioLink = /^#(library|create|fitting|looks|outfits|jobs)$/.test(location.hash);
const personal = path === '/studio' || (path === '/' && (local || studioLink));
const showcase = path === '/showcase' || path === '/';
document.title = `衣帽间 · ${path === '/try' ? '我的试衣间' : personal ? '我的衣橱' : showcase ? 'AI 穿搭灵感' : '页面未找到'}`;

function App() {
  return <div id="top">
    <a href="#main" className="skip-link" onClick={event => {event.preventDefault(); const main = document.getElementById('main'); if (main) {main.tabIndex = -1; main.focus();}}}>跳到主要内容</a>
    <Suspense fallback={<main id="main" className="container"><Loading text="正在打开…"/></main>}>
      {path === '/try' ? <TryOn/> : personal ? <Studio/> : showcase ? <Showcase/> : <main id="main" className="container"><Empty title="找不到这个页面" icon="image"><a className="text-link" href="/">回到首页</a></Empty></main>}
    </Suspense>
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
