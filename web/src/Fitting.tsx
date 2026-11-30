import { useMemo, useRef, useState, type FormEvent } from 'react';
import { jsonBody, request, rowUrl, useAction, useList, type LibraryItem } from './api';
import { libraryImage } from './Library';
import { Confirm, Dialog, Empty, Failure, Icon, Loading, Photo } from './ui';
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

function SlotPicker({ slot, selection, items, onChange }: {
  slot: Slot; selection: RecipeSelection; items: LibraryItem[]; onChange: (slot: Slot, value: string) => void;
}) {
  const id = selection[slot];
  const label = slotNames[slot];
  const current = items.find(item => item.id === id);
  const others = slots.filter(other => other !== slot).map(other => selection[other]);
  const options = items.filter(item => fitsSlot(item, slot) && !others.includes(item.id));
  const stale = id && !options.some(item => item.id === id);
  return <label className="fit-picker">
    <span className="fit-swatch" aria-hidden="true">
      {current ? <Photo src={libraryImage(current)} alt="" /> : <Icon name={slot === 'avatarId' ? 'image' : 'hanger'} size={22} />}
    </span>
    <span className="fit-picker-field">
      <span>{label}</span>
      <select aria-label={`选择${label}`} value={id} onChange={event => onChange(slot, event.target.value)}>
        <option value="">{options.length ? `选择${label}` : `暂无可选${label}`}</option>
        {stale && <option value={id} disabled>{current ? `${current.name}（需更换）` : '原素材已移除'}</option>}
        {options.map(item => <option value={item.id} key={item.id}>{[item.name, item.category, item.kind === 'garment' && (item.source === 'considering' ? '想买的' : '已经有的')].filter(Boolean).join(' · ')}</option>)}
      </select>
    </span>
  </label>;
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
    <div className="fit-photo">
      {item ? <Photo src={libraryImage(item)} alt={item.name} /> : <span className="fit-missing"><Icon name="image" />素材已移除</span>}
    </div>
    <figcaption><span>{slotNames[slot]}</span><strong>{item?.name || '素材已移除'}</strong></figcaption>
  </figure>;
}

function LookBoard({ selection, index }: { selection: RecipeSelection; index: ItemIndex }) {
  const garments = slots.filter(slot => slot !== 'avatarId' && selection[slot]);
  return <div className="fit-board" role="group" aria-label={`${selection.pose}姿势示意与素材原图拼贴`}>
    <figure className="fit-study"><PoseStudy pose={selection.pose} /><figcaption><span>{selection.pose}</span>姿势示意</figcaption></figure>
    <ReferencePhoto slot="avatarId" id={selection.avatarId} index={index} />
    <div className="fit-garments">{garments.map(slot => <ReferencePhoto key={slot} slot={slot} id={selection[slot]} index={index} />)}</div>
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
  const [selection, setSelection] = useState<RecipeSelection>(initial || blank);
  const [dressMode, setDressMode] = useState(() => initial ? Boolean(initial.dressId) :
    items.some(item => fitsSlot(item, 'dressId')) && !items.some(item => fitsSlot(item, 'topId') || fitsSlot(item, 'bottomId')));
  const [generated, setGenerated] = useState<{ signature: string; poses: Pose[] } | null>(null);
  const [saving, setSaving] = useState(false);
  const previewHeading = useRef<HTMLHeadingElement>(null);
  const index = useMemo(() => new Map(items.map(item => [item.id, item])), [items]);
  const problem = selectionProblem(selection, index);
  const signature = JSON.stringify(slots.map(slot => {
    const item = index.get(selection[slot]);
    return item ? [item.id, item.name, item.category, libraryImage(item)] : selection[slot];
  }));
  const generatedPoses = generated?.signature === signature ? generated.poses : [];
  const ready = !problem && generatedPoses.includes(selection.pose);
  const hasAvatar = items.some(item => fitsSlot(item, 'avatarId'));
  const hasGarment = items.some(item => fitsSlot(item, 'topId') || fitsSlot(item, 'bottomId') || fitsSlot(item, 'dressId'));
  const missing = slots.filter(slot => selection[slot] && !index.has(selection[slot])).map(slot => slotNames[slot]);
  const selectedClothes = [selection.topId, selection.bottomId, selection.dressId].map(id => index.get(id)?.name).filter(Boolean);
  function changeSlot(slot: Slot, value: string) {
    setGenerated(null);
    setSelection(previous => ({ ...previous, [slot]: value }));
  }
  function changeMode(dress: boolean) {
    if (dress === dressMode) return;
    setDressMode(dress);
    setGenerated(null);
    setSelection(previous => ({ ...previous, ...(dress ? { topId: '', bottomId: '' } : { dressId: '' }) }));
  }
  function generate() {
    if (problem) return;
    if (!ready) setGenerated({ signature, poses: [...generatedPoses, selection.pose] });
    previewHeading.current?.focus();
  }
  return <section aria-labelledby="fit-title" className="fit-room">
    <div className="section-title"><h2 id="fit-title">试穿间</h2>
      {hasAvatar && hasGarment && <button type="button" className="text-button fit-link" onClick={toLibrary}>衣橱 <Icon name="arrow" size={15} /></button>}
    </div>
    {!hasAvatar || !hasGarment ? <Empty title={!hasAvatar && !hasGarment ? '先为衣橱添入素材' : !hasAvatar ? '还缺一张形象照' : '还缺一件可搭配的衣物'}>
      {missing.length > 0 && <p>原搭配中的{missing.join('、')}已移除。</p>}
      <p>{!hasAvatar && !hasGarment ? '上传一张形象照和一件衣物，即可开始试穿搭配。' : !hasAvatar ? '到衣橱上传形象照，即可与衣物一起预览。' : '到衣橱上传上装、下装或连衣裙，即可预览。'}</p>
      <button className="button primary" onClick={toLibrary}><Icon name="upload" />去衣橱上传</button>
    </Empty> : <div className="fit-workspace">
      <div className="fit-controls">
        <h3>选择素材</h3>
        <SlotPicker slot="avatarId" items={items} selection={selection} onChange={changeSlot} />
        <div className="fit-modes" role="group" aria-label="搭配方式">
          <button type="button" aria-pressed={!dressMode} onClick={() => changeMode(false)}>分件搭配</button>
          <button type="button" aria-pressed={dressMode} onClick={() => changeMode(true)}>连衣裙</button>
        </div>
        <div className="fit-slots">{(dressMode ? ['dressId'] as const : ['topId', 'bottomId'] as const).map(slot => <SlotPicker key={slot} slot={slot} items={items} selection={selection} onChange={changeSlot} />)}</div>
        <div className="fit-generate">
          <fieldset className="fit-poses"><legend>预览姿势</legend><div>{poses.map(pose =>
            <button type="button" key={pose} aria-pressed={selection.pose === pose} onClick={() => setSelection(previous => ({ ...previous, pose }))}>
              {pose}{generatedPoses.includes(pose) && <><Icon name="check" size={12} /><span className="sr-only">已生成</span></>}
            </button>)}</div></fieldset>
          {problem && <p id="fit-hint" aria-live="polite">{problem}</p>}
          <button type="button" className="button primary" disabled={Boolean(problem)} aria-describedby={problem ? 'fit-hint' : undefined} onClick={generate}><Icon name="grid" size={16} />{ready ? '查看' : '生成'}{selection.pose}预览</button>
        </div>
      </div>
      <section className="fit-preview" aria-labelledby="fit-preview-heading">
        <header className="fit-preview-head"><h3 id="fit-preview-heading" tabIndex={-1} ref={previewHeading}>搭配预览</h3></header>
        {ready ? <>
          <LookBoard selection={selection} index={index} />
          <div className="fit-board-footer"><p>素材原图拼贴 · 姿势示意</p><button type="button" className="button secondary" onClick={() => setSaving(true)}><Icon name="plus" size={16} />保存搭配</button></div>
        </> : <div className="fit-preview-empty">
          <span className="fit-print-icon" aria-hidden="true"><Icon name="image" size={25} /></span>
          <p>{problem ? '选好形象照和衣服后，即可生成预览。' : `点击「生成${selection.pose}预览」，查看原图拼贴和姿势示意。`}</p>
        </div>}
      </section>
    </div>}
    {saving && ready && <SaveRecipe selection={selection} defaultTitle={initial?.title || selectedClothes.join(' · ')} onClose={() => setSaving(false)} onSaved={() => { setSaving(false); onSaved(); }} />}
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
    <div className="section-title"><h2 id="fit-saved-title">我的搭配</h2>
      {saved.items.length > 0 && <button type="button" className="button primary" onClick={toFitting}><Icon name="plus" size={16} />新建搭配</button>}
    </div>
    {saved.loading && <Loading text="正在读取搭配…" />}
    <Failure error={saved.error} retry={saved.reload} />
    {saved.ready && !saved.loading && !saved.error && !saved.items.length && <Empty title="还没有保存的搭配"><p>在试穿间生成预览后，保存喜欢的衣物组合。</p><button type="button" className="button primary" onClick={toFitting}>去试穿间 <Icon name="arrow" size={16} /></button></Empty>}
    <div className="fit-saved-grid">{saved.items.map(recipe => {
      const problem = selectionProblem(recipe, index);
      return <article className="fit-saved-card" key={recipe.id}>
        <LookBoard selection={recipe} index={index} />
        <div className="fit-saved-content"><h3>{recipe.title}</h3>
          {problem && <p className="fit-warning">{problem}</p>}
          <div className="fit-saved-actions"><button className="text-button fit-link" onClick={() => onReuse(recipe)}>{problem ? '补全搭配' : '复用搭配'} <Icon name="arrow" size={15} /></button><button className="text-button" onClick={() => setRemoving(recipe)}>删除</button></div>
        </div>
      </article>;
    })}</div>
    {removing && <DeleteRecipe recipe={removing} onClose={() => setRemoving(null)} onDeleted={() => { setRemoving(null); saved.reload(); }} />}
  </section>;
}
