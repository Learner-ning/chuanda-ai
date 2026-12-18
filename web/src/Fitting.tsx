import { useMemo, useState, type FormEvent } from 'react';
import { jsonBody, request, rowUrl, useAction, useList, type LibraryItem } from './api';
import { libraryImage } from './Library';
import { Confirm, Dialog, Failure, Icon, Loading, Photo } from './ui';
import './fitting.css';

export type RecipeSelection = {
  avatarId: string;
  topId: string;
  bottomId: string;
  dressId: string;
  pose: '正面' | '行走' | '侧身';
};
export type Recipe = RecipeSelection & { id: string; title: string };

type Pose = RecipeSelection['pose'];
type Slot = Exclude<keyof RecipeSelection, 'pose'>;
type ItemIndex = ReadonlyMap<string, LibraryItem>;
const slots: readonly Slot[] = ['avatarId', 'topId', 'bottomId', 'dressId'];
const slotNames: Record<Slot, string> = { avatarId: '形象照', topId: '上装', bottomId: '下装', dressId: '连衣裙' };
const poses: readonly Pose[] = ['正面', '行走', '侧身'];
const combinationsUrl = '/api/admin/combinations';
const portrait = new URL('../assets/editorial-portrait.jpg', import.meta.url).href;
const fabric = new URL('../assets/editorial-texture.jpg', import.meta.url).href;
const blank: RecipeSelection = { avatarId: '', topId: '', bottomId: '', dressId: '', pose: '正面' };

// Categories in the library are free text. Only known, unambiguous names restrict a slot.
const knownCategories = {
  topId: new Set('上装 上衣 外套 风衣 大衣 卫衣 毛衣 针织衫 开衫 西装外套 衬衫 衬衣 背心 吊带衫 夹克 t恤 t-shirt shirt blouse top tops jacket coat sweater'.split(' ')),
  bottomId: new Set('下装 裤 裤子 长裤 短裤 牛仔裤 西裤 阔腿裤 半裙 半身裙 短裙 裙裤 裤装 bottom bottoms trousers pants jeans shorts skirt'.split(' ')),
  dressId: new Set('连衣裙 连身裙 连体衣 连体裤 dress dresses jumpsuit'.split(' ')),
  accessory: new Set('鞋 鞋子 鞋履 鞋包 包 包袋 箱包 帽子 围巾 配饰 饰品 鞋靴 accessories shoes bag'.split(' ')),
};

function fitsSlot(item: LibraryItem, slot: Slot) {
  if (slot === 'avatarId') return item.kind === 'avatar';
  if (item.kind !== 'garment') return false;
  const category = (item.category || '').trim().toLowerCase();
  const known = Object.entries(knownCategories).find(([, aliases]) => aliases.has(category));
  return !known || known[0] === slot;
}

function selectionProblem(selection: RecipeSelection, index: ItemIndex) {
  for (const slot of slots) {
    const id = selection[slot];
    if (!id) continue;
    const item = index.get(id);
    if (!item) return `原搭配中的${slotNames[slot]}已移除，请重新选择。`;
    if (!fitsSlot(item, slot)) return `「${item.name}」的品类与${slotNames[slot]}不符，请重新选择。`;
  }
  if (!selection.avatarId) return '请选择一张形象照。';
  if (!selection.topId && !selection.bottomId && !selection.dressId) return '请至少选择一件衣物。';
  if (selection.dressId && (selection.topId || selection.bottomId)) return '连衣裙需单独搭配，请重新选择衣物。';
  const ids = slots.map(slot => selection[slot]).filter(Boolean);
  if (new Set(ids).size !== ids.length) return '每个位置需使用不同的素材。';
  return '';
}

// Three pose studies drawn as articulated figures. Ink lines distinguish the foreground limbs.
const figure: Record<Pose, { head: string; torso: string; far: string; near: string }> = {
  '正面': {
    head: 'M54 24c0-7 4-12 10-12s10 5 10 12c0 8-4 14-10 14s-10-6-10-14Z',
    torso: 'M59 41h10l12 5-4 21-6 15 5 16q-12 5-24 0l5-16-6-15-4-21Z',
    far: 'M49 49l-6 26-5 23m16 2-3 32-4 32-6 4',
    near: 'M79 49l6 26 5 23m-17 2 4 32 4 32 6 4',
  },
  '行走': {
    head: 'M62 23c0-7 4-12 10-12s10 5 9 12l-2 8q-3 8-9 6-9-3-8-14Z',
    torso: 'M65 40l11 3 5 8-8 19-8 13 1 16-22-4 8-18 2-20 4-12Z',
    far: 'M61 49 47 72 32 84m28 12-18 35-21 21-7-1',
    near: 'M75 51 85 71 102 65m-47 33 20 26 9 39 10 3',
  },
  '侧身': {
    head: 'M54 24q-1-13 9-13 10 0 10 11l5 7-5 1q0 9-9 9l-6-5Z',
    torso: 'M58 42l10-1 4 9q9 12 1 20l-6 13 5 14q-8 5-21 1l6-19-3-14q-4-13 4-23Z',
    far: 'M62 51 57 76 60 98m5 2 4 34-5 30 8 3',
    near: 'M64 50 60 75 68 99m-10 2-3 32 2 32 10 2',
  },
};

function PoseStudy({ pose }: { pose: Pose }) {
  const paths = figure[pose];
  return <svg className="fit-figure" viewBox="0 0 120 184" fill="none" aria-hidden="true" focusable="false">
    <path className="fit-guide" d="M10 169h100M60 8v160" />
    <g strokeLinecap="round" strokeLinejoin="round">
      <path d={paths.far} className="fit-limb-back" />
      <path d={paths.torso} className="fit-torso" />
      <path d={paths.head} className="fit-head" />
      <path d={paths.near} className="fit-limb-front" />
    </g>
  </svg>;
}

function ReferencePhoto({ slot, id, index }: { slot: Slot; id: string; index: ItemIndex }) {
  const item = index.get(id);
  return <figure className="fit-print">
    <div className="fit-photo">{item ? <Photo src={libraryImage(item)} alt={item.name} eager={slot === 'avatarId'}/> : <span className="fit-missing"><Icon name="image"/>素材已移除</span>}</div>
    <figcaption><span>{slotNames[slot]}</span><strong>{item?.name || '素材已移除'}</strong></figcaption>
  </figure>;
}

function LookBoard({ selection, index }: { selection: RecipeSelection; index: ItemIndex }) {
  const garments = slots.filter(slot => slot !== 'avatarId' && selection[slot]);
  const hasClothes = garments.length > 0;
  return <div className="fit-board" role="group" aria-label={selection.pose + '姿势示意与素材原图拼贴'}>
    <div className={'fit-images' + (hasClothes ? '' : ' fit-solo')}>
      {selection.avatarId ? <ReferencePhoto slot="avatarId" id={selection.avatarId} index={index}/> :
        <figure className="fit-print fit-example"><div className="fit-photo"><img src={portrait} alt="格纹西装人像示例" width="1050" height="1575"/></div><figcaption>示例照片</figcaption></figure>}
      {hasClothes && <div className="fit-garments">{garments.map(slot => <ReferencePhoto key={slot} slot={slot} id={selection[slot]} index={index}/>)}</div>}
    </div>
    <div className="fit-board-note"><span>{hasClothes ? '搭配原图拼贴' : selection.avatarId ? '形象照原图' : '形象照示例'}</span><span className="fit-study"><PoseStudy pose={selection.pose}/>{selection.pose}姿势示意</span></div>
  </div>;
}

function SaveRecipe({ selection, defaultTitle, onClose, onSaved }: {
  selection: RecipeSelection; defaultTitle: string; onClose: () => void; onSaved: () => void;
}) {
  const [title, setTitle] = useState(defaultTitle.slice(0, 120));
  const action = useAction();
  function submit(event: FormEvent) {
    event.preventDefault();
    void action.run(async () => {
      if (!title.trim()) throw new Error('请填写搭配名称。');
      const { avatarId, topId, bottomId, dressId, pose } = selection;
      await request<Recipe>(combinationsUrl, jsonBody('POST', { avatarId, topId, bottomId, dressId, pose, title: title.trim() }));
      onSaved();
    });
  }
  return <Dialog title="保存搭配" onClose={onClose} busy={action.busy}>
    <form onSubmit={submit}>
      <label className="fit-name">搭配名称<input autoFocus value={title} required maxLength={120} disabled={action.busy} onChange={event => setTitle(event.target.value)} /></label>
      <p className="fit-save-note">形象照、衣物和{selection.pose}姿势将保存到「我的搭配」。</p>
      <Failure error={action.error} />
      <div className="actions">
        <button type="button" className="button secondary" onClick={onClose} disabled={action.busy}>取消</button>
        <button className="button primary" disabled={action.busy || !title.trim()}>{action.busy ? '保存中…' : '确认保存'}</button>
      </div>
    </form>
  </Dialog>;
}

type FittingProps = { items: LibraryItem[]; initial: Recipe | null; toLibrary: () => void; onSaved: () => void };

export function Fitting(props: FittingProps) {
  return <FittingEditor key={props.initial?.id ?? ''} {...props} />;
}

function FittingEditor({ items, initial, toLibrary, onSaved }: FittingProps) {
  const index = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const avatar = items.find(item => item.kind === 'avatar');
  const firstClothingSlot = (['topId', 'bottomId', 'dressId'] as const).find(slot => items.some(item => fitsSlot(item, slot)));
  const [selection, setSelection] = useState<RecipeSelection>(() => initial || { ...blank, avatarId: avatar?.id || '' });
  const [slot, setSlot] = useState<Slot>(() => {
    if (initial?.dressId) return 'dressId';
    if (initial?.bottomId && !initial.topId) return 'bottomId';
    return firstClothingSlot || 'topId';
  });
  const [saving, setSaving] = useState(false);
  const problem = selectionProblem(selection, index);
  const otherId = slot === 'topId' ? selection.bottomId : slot === 'bottomId' ? selection.topId : '';
  const options = items.filter(item => fitsSlot(item, slot) && item.id !== otherId);
  const selectedNames = [selection.topId, selection.bottomId, selection.dressId].map(id => index.get(id)?.name).filter(Boolean);
  function choose(id: string) {
    setSelection(previous => {
      const next = { ...previous, [slot]: id };
      if (id && slot === 'dressId') { next.topId = ''; next.bottomId = ''; }
      if (id && (slot === 'topId' || slot === 'bottomId')) next.dressId = '';
      return next;
    });
  }
  return <section className="fit-room" aria-labelledby="fit-title">
    <div className="page-heading"><h1 id="fit-title">试穿间 <i lang="en" aria-hidden="true">Fitting room</i></h1>
      {avatar && firstClothingSlot && <button type="button" className="button primary" disabled={Boolean(problem)} aria-describedby={problem ? 'fit-hint' : undefined} onClick={() => setSaving(true)}><Icon name="stack" size={17}/>保存搭配</button>}
    </div>
    <div className="fit-workspace">
      <section className="fit-preview" aria-label="搭配预览"><LookBoard selection={selection} index={index}/></section>
      {!avatar || !firstClothingSlot ? <div className="fit-setup">
        <h2>{!avatar && !firstClothingSlot ? '从你的照片开始' : !avatar ? '添一张形象照' : '选一件衣服入橱'}</h2>
        <p>{!avatar && !firstClothingSlot ? '在衣橱添加一张形象照和一件衣物，即可开始搭配。' : !avatar ? '到衣橱添加自己的照片，和衣物一起预览。' : '衣服照片和购物截图都可以用来搭配。'}</p>
        <button className="button primary" onClick={toLibrary}><Icon name="plus" size={16}/>去衣橱添加</button>
      </div> : <div className="fit-controls">
        <div className="fit-control-heading"><h2>选择单品与形象照</h2><button className="text-button fit-link" onClick={toLibrary}>管理素材 <Icon name="arrow" size={15}/></button></div>
        <div className="fit-slot-bar"><div className="source-tabs" role="group" aria-label="素材位置">{slots.map(value =>
          <button type="button" key={value} aria-pressed={slot === value} onClick={() => setSlot(value)}>{slotNames[value]}</button>)}</div>
          {selection[slot] && <button type="button" className="text-button fit-clear" onClick={() => choose('')}>移除{slotNames[slot]}</button>}
        </div>
        {options.length > 0 ? <div className="fit-options" role="group" aria-label={'选择' + slotNames[slot]}>{options.map(item =>
          <button className="fit-option" type="button" key={item.id} aria-label={item.name} title={item.name} aria-pressed={item.id === selection[slot]} onClick={() => choose(item.id)}>
            <span className="option-image"><Photo src={libraryImage(item)} alt=""/>{item.id === selection[slot] && <span className="option-check"><Icon name="check" size={13}/></span>}</span>
            <span className="option-name">{item.name}</span>
          </button>)}</div> : <p className="fit-hint">暂无可选的{slotNames[slot]}。<button className="text-button" onClick={toLibrary}>去衣橱添加</button></p>}
        <fieldset className="fit-poses"><legend>姿势示意</legend><div>{poses.map(pose => <button type="button" key={pose} aria-pressed={selection.pose === pose} onClick={() => setSelection(previous => ({ ...previous, pose }))}><PoseStudy pose={pose}/>{pose}</button>)}</div></fieldset>
        {problem && <p id="fit-hint" className="fit-hint" role="status">{problem}</p>}
      </div>}
    </div>
    {saving && !problem && <SaveRecipe selection={selection} defaultTitle={initial?.title || selectedNames.join(' · ')} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); onSaved(); }}/>}
  </section>;
}

function DeleteRecipe({ recipe, onClose, onDeleted }: { recipe: Recipe; onClose: () => void; onDeleted: () => void }) {
  const action = useAction();
  return <Confirm title="删除搭配？" detail={`将从我的搭配中移除「${recipe.title}」。衣橱素材会保留。`} actionLabel="确认删除" busy={action.busy} error={action.error} onClose={onClose} onConfirm={() => void action.run(async () => {
    await request(rowUrl(combinationsUrl, recipe.id), { method: 'DELETE' });
    onDeleted();
  })} />;
}

export function SavedLooks({ items, onReuse, toFitting }: { items: LibraryItem[]; onReuse: (r: Recipe) => void; toFitting: () => void }) {
  const saved = useList<Recipe>(combinationsUrl);
  const [removing, setRemoving] = useState<Recipe | null>(null);
  const index = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  return <section aria-labelledby="fit-saved-title" className="fit-archive">
    <div className="page-heading"><h1 id="fit-saved-title">我的搭配 <i lang="en" aria-hidden="true">My looks</i></h1>
      {saved.items.length > 0 && <button type="button" className="button primary" onClick={toFitting}><Icon name="plus" size={16} />新建搭配</button>}
    </div>
    {saved.loading && <Loading text="正在读取搭配…" />}
    <Failure error={saved.error} retry={saved.reload} />
    {saved.ready && !saved.loading && !saved.error && !saved.items.length && <div className="album-empty">
      <img src={fabric} alt="" width="580" height="387"/>
      <div className="fit-setup"><h2>还没有保存的搭配</h2><p>在试穿间挑好衣服，就能把组合收在这里。</p><button type="button" className="button primary" onClick={toFitting}>去试穿间 <Icon name="arrow" size={16}/></button></div>
    </div>}
    <div className="fit-saved-grid">{saved.items.map((recipe, i) => {
      const problem = selectionProblem(recipe, index);
      return <article className="fit-saved-card" key={recipe.id}>
        <LookBoard selection={recipe} index={index} />
        <div className="fit-saved-content"><span lang="en" className="eyebrow">LOOK {String(i+1).padStart(2, '0')}</span><h3>{recipe.title}</h3>
          {problem && <p className="fit-warning">{problem}</p>}
          <div className="fit-saved-actions"><button className="text-button fit-link" onClick={() => onReuse(recipe)}>{problem ? '补全搭配' : '复用搭配'} <Icon name="arrow" size={15} /></button><button className="text-button" onClick={() => setRemoving(recipe)}>删除</button></div>
        </div>
      </article>;
    })}</div>
    {removing && <DeleteRecipe recipe={removing} onClose={() => setRemoving(null)} onDeleted={() => { setRemoving(null); saved.reload(); }} />}
  </section>;
}
