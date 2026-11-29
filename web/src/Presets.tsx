import React, { useState, type FormEvent } from 'react';
import { jsonBody, presetsUrl, request, rowUrl, useAction, type Preset, type PresetKind } from './api';
import { Confirm, Dialog, Empty, Failure, Icon } from './ui';

export const presetNames = {scene:'场景', pose:'姿势'};
function PresetRow({item, done}: {item:Preset; done:()=>void}) {
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [name, setName] = useState(item.name);
  const action = useAction();
  function submit(e: FormEvent) {
    e.preventDefault();
    void action.run(async () => {
      if (!name.trim()) throw new Error('请输入预设名称。');
      await request(rowUrl(presetsUrl,item.id),jsonBody('PATCH',{name:name.trim()}));
      setEditing(false); done();
    });
  }
  return <li className="preset-row">{editing ? <form className="inline-form" onSubmit={submit}><input aria-label="新的预设名称" value={name} onChange={e => setName(e.target.value)} required disabled={action.busy}/><button className="text-button" disabled={action.busy}>保存</button><button type="button" className="text-button" disabled={action.busy} onClick={() => setEditing(false)}>返回</button></form> : <><span>{item.name}</span><button className="text-button" onClick={() => {setName(item.name);setEditing(true);}}>改名</button><button className="text-button danger" onClick={() => setRemoving(true)}>删除</button></>}{!removing && <Failure error={action.error}/>}{removing && <Confirm title="删除预设？" detail={`从可复用${presetNames[item.kind]}中移除「${item.name}」。`} actionLabel="确认删除" onClose={() => setRemoving(false)} error={action.error} busy={action.busy} onConfirm={() => void action.run(async () => {await request(rowUrl(presetsUrl,item.id),{method:'DELETE'});setRemoving(false);done();})}/>}</li>;
}
export function Presets({kind, items, close, reload, error}: {kind:PresetKind;items:Preset[];close:()=>void;reload:()=>void;error:string}) {
  const [text, setText] = useState('');
  const add = useAction();
  const label = presetNames[kind];
  function submit(e:FormEvent) {
    e.preventDefault();
    void add.run(async () => {
      if (!text.trim()) throw new Error(`请输入${label}。`);
      await request(presetsUrl, jsonBody('POST',{kind,name:text.trim()}));
      setText(''); reload();
    });
  }
  const rows = items.filter(i => i.kind === kind);
  return <Dialog title={`管理${label}预设`} onClose={close} busy={add.busy}><form className="form-fields" onSubmit={submit}><label>新{label}<input value={text} required onChange={e => setText(e.target.value)} disabled={add.busy} placeholder={`填写可复用的${label}描述`}/></label><button className="button primary add-preset" disabled={add.busy || !text.trim()}><Icon name="plus"/>{add.busy ? '保存中…' : '添加预设'}</button></form><Failure error={add.error}/><Failure error={error} retry={reload}/>{rows.length ? <ul className="preset-list">{rows.map(i => <PresetRow key={i.id} item={i} done={reload}/>)}</ul> : !error && <Empty title={`暂无${label}预设`} icon="stack"/>}</Dialog>;
}
