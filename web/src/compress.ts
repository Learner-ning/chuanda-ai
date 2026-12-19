const MAX_BYTES = 2 * 1024 * 1024;
const MAX_EDGE = 1280;
export const uploadTypes = 'image/jpeg,image/png,image/webp';

export async function compressImage(file: File, preserveAlpha = false, maxEdge = MAX_EDGE): Promise<File> {
  if (!uploadTypes.split(',').includes(file.type.toLowerCase())) throw new Error('请选择 JPEG、PNG 或 WebP 图片。');
  if (file.size > 32 * 1024 * 1024) throw new Error('照片超过 32 MB，请先缩小或裁剪后再试。');
  const url = URL.createObjectURL(file);
  const img = new Image();
  let canvas: HTMLCanvasElement | undefined;
  try {
    img.src = url;
    try { await img.decode(); } catch { throw new Error('这张图片无法解码，请重新选择。'); }
    const ratio = Math.min(1, maxEdge / Math.max(img.naturalWidth, img.naturalHeight));
    let width = Math.max(1, Math.round(img.naturalWidth * ratio));
    let height = Math.max(1, Math.round(img.naturalHeight * ratio));
    canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    if (!context) throw new Error('浏览器无法处理图片。');
    for (;;) {
      canvas.width = width;
      canvas.height = height;
      const transparent = preserveAlpha && file.type !== 'image/jpeg';
      if (!transparent) {
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, width, height);
      }
      context.drawImage(img, 0, 0, width, height);
      for (const quality of [0.9, 0.78, 0.62]) {
        const surface = canvas;
        const blob = await new Promise<Blob | null>(resolve => surface.toBlob(resolve, transparent ? 'image/webp' : 'image/jpeg', quality));
        if (!blob || !uploadTypes.split(',').includes(blob.type)) throw new Error('浏览器无法导出图片。');
        const ext = blob.type === 'image/jpeg' ? 'jpg' : blob.type.split('/')[1];
        if (blob.size > 0 && blob.size <= MAX_BYTES) return new File([blob], `${file.name.replace(/\.[^.]+$/, '') || 'image'}.${ext}`, {type:blob.type});
      }
      if (Math.max(width, height) <= 128) throw new Error('图片压缩后仍然超过 2 MiB，请选择其他图片。');
      width = Math.max(1, Math.floor(width * 0.75));
      height = Math.max(1, Math.floor(height * 0.75));
    }
  } finally {
    URL.revokeObjectURL(url);
    if (canvas) { canvas.width = 0; canvas.height = 0; }
  }
}
