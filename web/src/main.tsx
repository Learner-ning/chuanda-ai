import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import { Empty, Footer, Header, Loading } from './ui';
import './style.css';

const Studio = lazy(() => import('./Studio'));
const Showcase = lazy(() => import('./Showcase').then(module => ({ default: module.Showcase })));
const path = window.location.pathname.replace(/\/+$/, '') || '/';
const personal = path === '/' || path === '/studio';
const showcase = path === '/showcase';
document.title = `${personal ? '我的衣橱' : showcase ? '穿搭橱窗' : '页面未找到'} · 橱窗吧`;

function App() {
  return <div id="top">
    <a href="#main" className="skip-link" onClick={event => {event.preventDefault(); const main = document.getElementById('main'); if (main) {main.tabIndex = -1; main.focus();}}}>跳到主要内容</a>
    {showcase && <Header studio={false}/>}
    <Suspense fallback={<main id="main" className="container"><Loading text="正在打开…"/></main>}>
      {personal ? <Studio/> : showcase ? <Showcase/> : <main id="main" className="container"><Empty title="找不到这个页面" icon="image"><a className="text-link" href="/">回到我的衣橱</a></Empty></main>}
    </Suspense>
    {showcase && <Footer/>}
  </div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
