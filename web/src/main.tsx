import React, { Suspense, lazy } from 'react';
import { createRoot } from 'react-dom/client';
import { Showcase } from './Showcase';
import { Empty, Footer, Header, Loading } from './ui';
import './style.css';

const Studio = lazy(() => import('./Studio'));
const path = window.location.pathname.replace(/\/+$/, '') || '/';
const studio = path === '/studio';
document.title = `${studio ? '造型工作室' : path==='/' ? '穿搭橱窗' : '页面未找到'} · 橱窗吧`;
function App() {
  return <div id="top"><a href="#main" className="skip-link">跳到主要内容</a><Header studio={studio}/>{studio ? <Suspense fallback={<main id="main" className="container"><Loading text="正在打开工作室…"/></main>}><Studio/></Suspense> : path==='/' ? <Showcase/> : <main id="main" className="container"><Empty title="页面未找到" icon="image"><a className="text-link" href="/">回到作品橱窗</a></Empty></main>}<Footer/></div>;
}
createRoot(document.getElementById('root')!).render(<App/>);
