import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from 'react';
import { Icon } from './ui';
import './overlay.css';

type Props = {
  avatar: string;
  garment: string;
  category: '上装' | '下装' | '连衣裙';
  onReady: (render: (() => Promise<Blob>) | null) => void;
};
type Rect = { x: number; y: number; w: number; h: number };
type Layer = Rect & { image: HTMLImageElement | HTMLCanvasElement };
type Scene = { person: HTMLImageElement; original: Layer; cut?: Layer; frame: Rect; w: number; h: number };
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

async function load(url: string) {
  const image = new Image();
  image.src = url;
  await image.decode();
  return image;
}

function dimensions(image: HTMLImageElement, limit: number) {
  const ratio = Math.min(1, limit / Math.max(image.naturalWidth, image.naturalHeight));
  return { w: Math.max(1, Math.round(image.naturalWidth * ratio)), h: Math.max(1, Math.round(image.naturalHeight * ratio)) };
}

// Only erase background reachable from an edge. Keep native alpha, including translucent fabric.
function cutout(image: HTMLImageElement, limit: number): Layer | undefined {
  const { w, h } = dimensions(image, limit);
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx || w < 8 || h < 8) return;
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h);
  const rgba = pixels.data;
  let left = w, top = h, right = -1, bottom = -1, clear = 0;
  for (let i = 0; i < w * h; i++) {
    if (rgba[i * 4 + 3] < 8) { clear++; continue; }
    const x = i % w, y = Math.floor(i / w);
    left = Math.min(x, left); right = Math.max(x, right);
    top = Math.min(y, top); bottom = Math.max(y, bottom);
  }
  if (right < 0) throw new Error('图片没有可见内容');
  if (clear > 0) return { image: canvas, x: left, y: top, w: right - left + 1, h: bottom - top + 1 };

  // A screenshot may have navigation bars or icons in all four corners.
  const edge: number[] = [];
  for (let x = 0; x < w; x++) edge.push(x, (h - 1) * w + x);
  for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);
  const colors = new Map<number, { count: number; r: number; g: number; b: number }>();
  let main = { count: 0, r: 0, g: 0, b: 0 };
  for (const i of edge) {
    const r = rgba[i * 4], g = rgba[i * 4 + 1], b = rgba[i * 4 + 2];
    const key = (r >> 4) * 256 + (g >> 4) * 16 + (b >> 4);
    const color = colors.get(key) ?? { count: 0, r: 0, g: 0, b: 0 };
    color.count++; color.r += r; color.g += g; color.b += b;
    colors.set(key, color);
    if (color.count > main.count) main = color;
  }
  if (main.count < edge.length * .2) return;
  const red = main.r / main.count, green = main.g / main.count, blue = main.b / main.count;
  const queue = new Int32Array(w * h);
  const mask = new Uint8Array(w * h); // 0 pending, 1 background, 2 subject visited
  let count = 0;
  function visit(i: number, mark: number) {
    if (mask[i]) return;
    const p = i * 4;
    if (mark === 1 && Math.max(Math.abs(rgba[p] - red), Math.abs(rgba[p + 1] - green), Math.abs(rgba[p + 2] - blue)) > 20) return;
    mask[i] = mark;
    queue[count++] = i;
  }
  function flood(mark: number) {
    for (let j = 0; j < count; j++) {
      const i = queue[j], x = i % w;
      if (x > 0) visit(i - 1, mark);
      if (x < w - 1) visit(i + 1, mark);
      if (i >= w) visit(i - w, mark);
      if (i < w * (h - 1)) visit(i + w, mark);
    }
  }
  for (const i of edge) visit(i, 1);
  flood(1);
  if (count < w * h * .04) return;

  // Reconnect thin horizontal stripes in the same color as the backdrop.
  for (let x = 0; x < w; x++) {
    let last = -h;
    for (let y = 0; y < h; y++) {
      if (mask[y * w + x]) continue;
      if (y - last <= h * .025) for (let row = last + 1; row < y; row++) mask[row * w + x] = 0;
      last = y;
    }
  }
  // Keep the main object's crop, leaving detached text and controls outside it.
  let best: Rect | undefined, score = 0;
  for (let i = 0; i < w * h; i++) {
    if (mask[i]) continue;
    count = 0;
    visit(i, 2);
    flood(2);
    if (count < w * h * .015) continue;
    left = w; right = -1; top = h; bottom = -1;
    for (let j = 0; j < count; j++) {
      const x = queue[j] % w, y = Math.floor(queue[j] / w);
      left = Math.min(x, left); right = Math.max(x, right);
      top = Math.min(y, top); bottom = Math.max(y, bottom);
    }
    const centrality = 1 - Math.abs((left + right) / (2 * w) - .5) - Math.abs((top + bottom) / (2 * h) - .5);
    if (count * centrality > score && bottom - top > h * .08) {
      score = count * centrality;
      best = { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
    }
  }
  if (!best) return;
  for (let i = 0; i < mask.length; i++) if (mask[i] === 1) rgba[i * 4 + 3] = 0;
  ctx.putImageData(pixels, 0, 0);
  return { image: canvas, ...best };
}

function prepare(person: HTMLImageElement, item: HTMLImageElement, category: Props['category']): Scene {
  const { w, h } = dimensions(person, 1920);
  const original = { image: item, x: 0, y: 0, w: item.naturalWidth, h: item.naturalHeight };
  const cut = cutout(item, 1152);
  const layer = cut ?? original;
  const aspect = layer.w / layer.h;
  // Estimate the head-to-toe span on a tiny copy, with a centered full-length fallback.
  const body = cutout(person, 192);
  let center = w * .5, crown = h * .065, span = h * .86;
  if (body && body.h > body.image.height * .48 && body.w < body.h * .88) {
    center = (body.x + body.w / 2) * w / body.image.width;
    crown = body.y * h / body.image.height;
    span = body.h * h / body.image.height;
  }
  const [start, width, height] = category === '上装'
    ? [.17, clamp(.365 * aspect, .245, .43), clamp(.33 / aspect, .245, .365)]
    : category === '下装'
      ? [.44, clamp(.49 * aspect, .20, .35), clamp(.23 / aspect, .22, .53)]
      : [.17, clamp(.64 * aspect, .26, .44), clamp(.32 / aspect, .46, .78)];
  const frame = { x: center, y: crown + (start + height / 2) * span, w: width * span, h: height * span };
  return { person, original, cut, frame, w, h };
}

const initial = { dx: 0, dy: 0, size: 100, width: 100, height: 100, remove: true };
const sliders = [['size', '大小'], ['width', '宽度'], ['height', '高度']] as const;

function renderJpeg(canvas: HTMLCanvasElement) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(blob => blob?.type === 'image/jpeg' ? resolve(blob) : reject(new Error('图片保存失败，请重试。')), 'image/jpeg', .94);
  });
}

function Editor({ scene, onReady }: { scene: Scene; onReady: Props['onReady'] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ id: number; x: number; y: number; scale: number } | null>(null);
  const [pose, setPose] = useState(initial);
  const { w, h, original, cut, frame } = scene;
  const layer = pose.remove && cut ? cut : original;
  const width = Math.min(w, frame.w * pose.size * pose.width / 10000);
  const height = Math.min(h, frame.h * pose.size * pose.height / 10000);
  const x = clamp(frame.x + pose.dx - width / 2, 0, w - width);
  const y = clamp(frame.y + pose.dy - height / 2, 0, h - height);

  useLayoutEffect(() => {
    const ctx = canvas.current!.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(scene.person, 0, 0, w, h);
    ctx.drawImage(layer.image, layer.x, layer.y, layer.w, layer.h, x, y, width, height);
  }, [scene, layer, x, y, width, height, w, h]);

  useEffect(() => {
    const current = canvas.current!;
    onReady(() => renderJpeg(current));
    return () => onReady(null);
  }, [onReady]);

  function move(left: number, top: number) {
    const dx = clamp(left, 0, w - width) + width / 2 - frame.x;
    const dy = clamp(top, 0, h - height) + height / 2 - frame.y;
    setPose(previous => ({ ...previous, dx, dy }));
  }
  function start(event: PointerEvent<HTMLCanvasElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const scale = Math.min(bounds.width / w, bounds.height / h);
    if (!scale) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { id: event.pointerId, x: event.clientX - x * scale, y: event.clientY - y * scale, scale };
  }
  function slide(event: PointerEvent<HTMLCanvasElement>) {
    const from = drag.current;
    if (from?.id === event.pointerId) move((event.clientX - from.x) / from.scale, (event.clientY - from.y) / from.scale);
  }
  function finish(event: PointerEvent<HTMLCanvasElement>) {
    if (drag.current?.id === event.pointerId) drag.current = null;
  }

  return <>
    <div className="overlay-preview">
      <canvas ref={canvas} width={w} height={h} tabIndex={0} aria-label="手动试搭预览，拖动衣服或按方向键调整位置"
        onPointerDown={start} onPointerMove={slide} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
        onKeyDown={event => {
          const delta = Math.max(1, h / 320) * (event.shiftKey ? 5 : 1);
          if (event.key === 'ArrowLeft') move(x - delta, y);
          else if (event.key === 'ArrowRight') move(x + delta, y);
          else if (event.key === 'ArrowUp') move(x, y - delta);
          else if (event.key === 'ArrowDown') move(x, y + delta);
          else return;
          event.preventDefault();
        }} />
    </div>
    <div className="overlay-tools">
      <span><Icon name="expand" size={15}/>拖动衣服调整位置</span>
      {cut && <button type="button" className="overlay-cut" aria-pressed={pose.remove} onClick={() => setPose({ ...pose, remove: !pose.remove })}>
        {pose.remove && <Icon name="check" size={13}/>}自动去底
      </button>}
      <button type="button" onClick={() => setPose(initial)}><Icon name="refresh" size={14}/>重置</button>
    </div>
    <div className="overlay-sliders">
      {sliders.map(([key, label]) => <label key={key}>{label}<span>{pose[key]}%</span>
        <input aria-label={label} type="range" min={35} max={200} value={pose[key]} onChange={event => setPose({ ...pose, [key]: event.currentTarget.valueAsNumber })}/>
      </label>)}
    </div>
  </>;
}

export function GarmentOverlay({ avatar, garment, category, onReady }: Props) {
  const [scene, setScene] = useState<Scene>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setScene(undefined);
    Promise.all([load(avatar), load(garment)]).then(([person, item]) => {
      if (active) setScene(prepare(person, item, category));
    }).catch(() => {
      if (active) { setFailed(true); onReady(null); }
    });
    return () => { active = false; };
  }, [avatar, garment, category, onReady]);
  return <div className="overlay-editor">
    {scene ? <Editor scene={scene} onReady={onReady}/> : <div className="overlay-preview" role={failed ? 'alert' : 'status'}>
      {failed ? '图片无法预览，请换一张照片。' : '正在准备试搭…'}
    </div>}
  </div>;
}
