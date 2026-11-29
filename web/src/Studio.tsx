import React, { useEffect, useState } from 'react';
import { libraryUrl, useList, type LibraryItem } from './api';
import { Empty, Failure, Icon, Loading, type IconName } from './ui';
import { Library } from './Library';
import { Generate, Jobs } from './Generate';
import { Outfits } from './Outfits';

const panels = { library: ['素材衣橱','hanger'], create: ['穿搭创作','plus'], jobs: ['任务记录','clock'], outfits: ['作品管理','stack'] } as const;
type Panel = keyof typeof panels;
function readPanel(): Panel {
  const hash = location.hash.slice(1);
  return Object.hasOwn(panels,hash) ? hash as Panel : 'library';
}
export default function Studio() {
  const [denied,setDenied] = useState(false);
  const [unconfigured,setUnconfigured] = useState(false);
  const [panel,setPanel] = useState<Panel>(readPanel);
  const [notice,setNotice] = useState('');
  const library = useList<LibraryItem>(denied ? null : libraryUrl);
  useEffect(() => {
    if (library.ready || !library.error) return;
    setUnconfigured(/尚未配置/.test(library.error));
  }, [library.ready, library.error]);
  useEffect(() => {
    const deny = () => {setDenied(true);setNotice('');};
    const change = () => {setPanel(readPanel());setNotice('');};
    window.addEventListener('studio-access-denied',deny);
    window.addEventListener('hashchange',change);
    return () => {window.removeEventListener('studio-access-denied',deny);window.removeEventListener('hashchange',change);};
  }, []);
  function select(next:Panel, clear = true) {
    history.pushState(null,'',`#${next}`);setPanel(next);if (clear) setNotice('');
  }
  return <main id="main" className="container studio"><div className="studio-intro"><div><div className="eyebrow"><span className="rule"/>VITRINE ATELIER</div><h1>造型工作室</h1><p>整理衣橱素材，创作并发布穿搭作品。</p></div><span className="studio-seal"><Icon name="lock" size={15}/> 私人工作区</span></div>
    {denied ? <Empty icon="lock" title="需要管理员身份"><p>请使用获准的账号完成 Cloudflare Access 验证。</p><a href="/studio" className="button primary">重新验证 <Icon name="arrow"/></a></Empty> : unconfigured ? <Empty icon="lock" title="工作室尚未开放"><p>本页面的管理员登录尚未配置。作品橱窗仍可正常访问。</p><a href="/" className="button secondary">回到作品橱窗</a></Empty> : <>{!library.ready && library.loading && <Loading text="正在验证访问权限…"/>}<Failure error={library.error} retry={library.reload}/>{library.ready && <><nav className="panel-nav" aria-label="工作室功能">{(Object.entries(panels) as [Panel, readonly [string,IconName]][]).map(([key,[label,icon]]) => <a key={key} href={`#${key}`} aria-current={panel===key ? 'page' : undefined} onClick={e=>{if(e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return;e.preventDefault();if(panel!==key) select(key);}}><Icon name={icon}/>{label}</a>)}</nav><div aria-live="polite">{notice && <div className="success-box"><Icon name="check"/><span>{notice}</span><button className="icon-button" aria-label="关闭提示" onClick={()=>setNotice('')}><Icon name="close" size={14}/></button></div>}</div><div className="studio-panel" key={panel}>{panel==='library' && <Library items={library.items} reload={library.reload} notify={setNotice}/>} {panel==='create' && <Generate items={library.items} toLibrary={()=>select('library')} toJobs={()=>select('jobs',false)} notify={setNotice}/>} {panel==='jobs' && <Jobs notify={setNotice}/>} {panel==='outfits' && <Outfits notify={setNotice}/>}</div></>}</>}
  </main>;
}
