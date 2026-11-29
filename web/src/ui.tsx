import React, { useEffect, useId, useRef, useState, type ReactNode } from 'react';

const paths = {
  arrow: 'M4 12h15m-6-6 6 6-6 6', down: 'M12 4v15m-6-6 6 6 6-6', outside: 'M6 18 18 6M7 6h11v11',
  close: 'm6 6 12 12M18 6 6 18', plus: 'M12 5v14M5 12h14', left: 'm14 5-7 7 7 7', right: 'm10 5 7 7-7 7',
  hanger: 'M10 7a2 2 0 1 1 3 1.73c-.7.43-1 .88-1 1.77V12l8.25 4.9a1.15 1.15 0 0 1-.57 2.1H4.32a1.15 1.15 0 0 1-.57-2.1L12 12',
  grid: 'M3 3h7v7H3zm11 0h7v7h-7zM3 14h7v7H3zm11 0h7v7h-7z',
  filter: 'M3 7h7m4 0h7M3 17h11m4 0h3M10 4v6m6 4v6',
  expand: 'M14 4h6v6M10 20H4v-6m16-10-7 7m-9 9 7-7',
  image: 'M4 4h16v16H4zM4 16l5-5 4 4 3-3 4 4M15 8h.01',
  lock: 'M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3m-4 5v2',
  upload: 'M4 15v5h16v-5M12 16V3m-5 5 5-5 5 5',
  refresh: 'M20 4v5h-5M4 20v-5h5M5.3 9a7 7 0 0 1 12-4L20 9M4 15l2.7 4a7 7 0 0 0 12-4',
  stack: 'm3 8 9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-10v5m0-9v1',
  check: 'm4 12 5 5L20 6', edit: 'm4 15 11-11 4 4L8 19l-5 1zm9-9 4 4',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Zm0-14v5l3 2',
  studio: 'M4 13h6V4H4zm10 7h6V4h-6zM4 20h6v-3H4z',
};
export type IconName = keyof typeof paths;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.55" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false"><path d={paths[name]}/></svg>;
}
export function Brand() {
  return <a className="brand" href="/" aria-label="橱窗吧首页"><span className="brand-symbol" aria-hidden="true"><span/></span><span className="brand-word">橱窗吧<span className="brand-en" lang="en">VITRINE</span></span></a>;
}
export function Header({ studio }: { studio: boolean }) {
  return <header className="site-header"><div className="container header-row"><Brand/><nav aria-label="主导航"><a className={`public-nav ${!studio ? 'active' : ''}`} aria-current={!studio ? 'page' : undefined} href="/">作品橱窗</a><a className={`studio-nav ${studio ? 'active' : ''}`} aria-current={studio ? 'page' : undefined} href="/studio"><Icon name="studio" size={15}/> 工作室</a></nav></div></header>;
}
export function Footer() {
  return <footer className="site-footer"><div className="container footer-row"><span>橱窗吧 <i lang="en">Vitrine</i></span><a href="#top">回到顶部 ↑</a></div></footer>;
}
export function Dialog({ title, onClose, busy = false, wide = false, onKeyDown, children }: { title: string; onClose: () => void; busy?: boolean; wide?: boolean; onKeyDown?: React.KeyboardEventHandler<HTMLDialogElement>; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const overflow = document.body.style.overflow;
    el.showModal();
    document.body.style.overflow = 'hidden';
    return () => { el.close(); document.body.style.overflow = overflow; if (previous?.isConnected) previous.focus({ preventScroll: true }); };
  }, []);
  return <dialog ref={ref} onKeyDown={onKeyDown} className={`dialog ${wide ? 'dialog-wide' : ''}`} aria-labelledby={id} onCancel={event => { event.preventDefault(); if (!busy) onClose(); }} onClick={event => {
    if (event.target !== event.currentTarget || busy) return;
    const r = event.currentTarget.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) onClose();
  }}><div className="dialog-heading"><h2 id={id}>{title}</h2><button type="button" className="icon-button" onClick={onClose} aria-label="关闭对话框" disabled={busy}><Icon name="close"/></button></div>{children}</dialog>;
}
export function Photo({ src, alt, eager = false }: { src: string; alt: string; eager?: boolean }) {
  const [failed, setFailed] = useState('');
  if (!src || failed === src) return <span className="photo-fallback" role="img" aria-label={`${alt}，图片加载失败`}><Icon name="image"/><span>图片暂不可用</span></span>;
  return <img src={src} alt={alt} loading={eager ? 'eager' : 'lazy'} decoding="async" onError={() => setFailed(src)}/>;
}
export function Empty({ title, children, icon = 'hanger' }: { title: string; children?: ReactNode; icon?: IconName }) {
  return <div className="empty"><span className="empty-icon"><Icon name={icon} size={28}/></span><h3>{title}</h3>{children && <div className="empty-detail">{children}</div>}</div>;
}
export function Failure({ error, retry }: { error: string; retry?: () => void }) {
  return error ? <div className="error-box" role="alert"><Icon name="info"/><span>{error}</span>{retry && <button type="button" className="text-button" onClick={retry}>重试</button>}</div> : null;
}
export function Loading({ text = '正在加载…' }: { text?: string }) {
  return <div className="loading" role="status"><span className="spinner"/>{text}</div>;
}
export function Tags({ tags }: { tags: string[] }) {
  return tags?.length ? <div className="tags">{tags.map(tag => <span key={tag}>#{tag}</span>)}</div> : null;
}
export function Confirm({ title, detail, actionLabel, onClose, onConfirm, busy, error }: { title: string; detail: string; actionLabel: string; onClose: () => void; onConfirm: () => void; busy: boolean; error: string }) {
  return <Dialog title={title} onClose={onClose} busy={busy}><p className="confirm-detail">{detail}</p><Failure error={error}/><div className="actions"><button className="button secondary" onClick={onClose} disabled={busy}>返回</button><button className="button primary" onClick={onConfirm} disabled={busy}>{busy ? '处理中…' : actionLabel}</button></div></Dialog>;
}
