// Match a white product panel surrounded by dark shopping-app controls.
// Only the send preview is cropped. The wardrobe retains the complete image.
export async function productPhoto(source: Blob): Promise<Blob | null> {
  const image = await createImageBitmap(source);
  const { width: w, height: h } = image;
  try {
    if (h < 1.78 * w || w < 160) return null;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, w, h).data;
    const border = Math.floor(w * .035);
    function edge(y: number, white: boolean) {
      let count = 0;
      for (let x = 0; x < border; x++) {
        for (const column of [x, w - x - 1]) {
          const i = 4 * (y * w + column);
          if (pixels[i+3] < 245) continue;
          if (white ? Math.min(pixels[i],pixels[i+1],pixels[i+2]) > 230 : Math.max(pixels[i],pixels[i+1],pixels[i+2]) < 85) count++;
        }
      }
      return count > border * 1.8;
    }
    if (!edge(Math.floor(h*.03),false) || !edge(Math.floor(h*.94),false)) return null;
    let top = 0, bottom = 0, start = 0;
    for (let y = 0; y <= h; y++) {
      if (y < h && edge(y,true)) continue;
      if (y - start > bottom - top) { top = start; bottom = y; }
      start = y + 1;
    }
    if (top < h*.04 || bottom > h*.94 || bottom-top < w*.78 || bottom-top > w*1.65) return null;

    // Keep a generous margin around the entire garment, including light knits.
    let left = w, right = 0, first = bottom, last = top;
    for (let y = top+3; y < bottom-3; y++) {
      for (let x = border; x < w-border; x++) {
        const i = 4 * (y*w+x);
        if (Math.min(pixels[i],pixels[i+1],pixels[i+2]) > 232) continue;
        left = Math.min(left,x); right = Math.max(right,x);
        first = Math.min(first,y); last = Math.max(last,y);
      }
    }
    if (right-left < .25*w || last-first < .35*w) return null;
    const pad = Math.ceil(.09*w);
    const x = Math.max(0,left-pad), y = Math.max(top,first-pad);
    canvas.width = Math.min(w,right+1+pad)-x;
    canvas.height = Math.min(bottom,last+1+pad)-y;
    ctx.drawImage(image,-x,-y);
    return await new Promise<Blob | null>(resolve => canvas.toBlob(resolve,'image/jpeg',.94));
  } finally { image.close(); }
}
