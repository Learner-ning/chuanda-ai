import { useRef, useState } from 'react';
import { features, type Editorial } from './editorial';
import { Icon, Spark } from './ui';

const cutout = new URL('../assets/rose-cutout.webp', import.meta.url).href;
const num = (n: number) => String(n).padStart(2, '0');

function Collage({ issue }: { issue: typeof features[number] }) {
  return <span className="collage" aria-hidden="true">
    <span className="grid-paper"/>
    <span className="print"><img src={issue.detail} alt="" fetchPriority="high"/><span lang="en">{issue.caption}</span></span>
    <img className={issue.theme === 'rose' ? 'cutout' : 'portrait-print'} src={issue.theme === 'rose' ? cutout : issue.look.imageUrl} alt="" fetchPriority="high"/>
    <svg className="ink-heart" viewBox="0 0 100 86" fill="none" stroke="currentColor" strokeLinecap="round" strokeLinejoin="round" strokeWidth="3.4">
      <path d="M37 76C28 55 -5 29 10 15 22 4 37 21 41 36 51 10 79 -6 87 9 98 30 60 63 36 79 45 69 69 53 81 29"/>
    </svg>
    <svg className="ink-marks" viewBox="0 0 70 68" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="4.2">
      <path d="M25 37 3 21m35 3L23 3m29 15L55 5"/>
    </svg>
    <span className="doodle-stars"><Spark size={46}/><Spark size={21}/></span>
  </span>;
}

export function Lookbook({ open }: { open: (look: Editorial) => void }) {
  const [page, setPage] = useState(0);
  const start = useRef<{ x: number; y: number } | null>(null);
  const issue = features[page];
  const shift = (step: number) => setPage(i => (i + step + features.length) % features.length);
  return <section className={`lookbook ${issue.theme}`} aria-label="精选穿搭" aria-roledescription="轮播图"
    onTouchStart={e => { const t = e.touches[0]; start.current = e.touches.length === 1 ? { x: t.clientX, y: t.clientY } : null; }}
    onTouchEnd={e => {
      const t = e.changedTouches[0];
      if (!start.current) return;
      const dx = t.clientX - start.current.x, dy = t.clientY - start.current.y;
      if (Math.abs(dx) > Math.max(48, Math.abs(dy) * 1.5)) shift(dx < 0 ? 1 : -1);
      start.current = null;
    }}>
    <div className="container cover-layout">
      <div className="cover-copy">
        <p className="issue-label"><Spark size={16}/> 本期精选 <span/> VOL. {num(page + 1)}</p>
        <h1><span className="sr-only">穿搭橱窗</span><span aria-hidden="true" lang="en" className="cover-word">Lookbook<svg viewBox="0 0 250 24" fill="none" preserveAspectRatio="none"><path d="M4 21C69 6 157 1 245 5M51 23Q137 8 216 10" stroke="currentColor" strokeLinecap="round" strokeWidth="3"/></svg></span></h1>
        <div key={page} className="issue-summary" aria-live="polite"><h2>{issue.look.title}</h2><p>{issue.line}</p></div>
        <div className="cover-buttons"><button className="button primary cover-action" onClick={() => open(issue.look)}>查看搭配 <Icon name="next" size={19}/></button>
          <a className="button secondary cover-action" href="/try"><Icon name="hanger" size={19}/>上传试衣</a></div>
      </div>
      <button className="artwork" onClick={() => open(issue.look)} aria-label={`查看${issue.look.title}详情`}><Collage key={page} issue={issue}/></button>
      <div className="issue-controls">
        <button aria-label="上一期" className="icon-button" onClick={() => shift(-1)}><Icon name="previous"/></button>
        <span>{num(page + 1)}</span><span className="track"><span style={{ width: `${100 / features.length}%`, transform: `translateX(${page * 100}%)` }}/></span><span>{num(features.length)}</span>
        <button aria-label="下一期" className="icon-button" onClick={() => shift(1)}><Icon name="next"/></button>
      </div>
    </div>
  </section>;
}
