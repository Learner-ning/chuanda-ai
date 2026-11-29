import jpeg from 'jpeg-js';
// The browser build bundles its inflater, compatible with the Workers runtime.
import png from 'pngjs/browser.js';
import { Buffer } from 'node:buffer';

const pixels = 2_000_000;
const invalid = () => Object.assign(new Error('图片无法解码，请选择清晰的 JPEG 或 PNG，最多 200 万像素。'), { status: 422 });

export async function normalizeImage(blob) {
  if (!(blob instanceof Blob) || blob.size === 0 || blob.size > 8 * 1024 * 1024) throw invalid();
  const data = Buffer.from(await blob.arrayBuffer());
  let raster;
  try {
    if (data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) {
      const width = data.readUInt32BE(16), height = data.readUInt32BE(20);
      if (!width || !height || width * height > pixels || data[28] !== 0) throw invalid();
      raster = png.PNG.sync.read(data);
    } else {
      raster = jpeg.decode(data, { useTArray: true, tolerantDecoding: false, maxResolutionInMP: 2, maxMemoryUsageInMB: 48 });
    }
    if (!raster.width || !raster.height || raster.width * raster.height > pixels) throw invalid();
    // The codec can preserve EXIF and comments if passed its whole decoded object.
    const encoded = jpeg.encode({ data: raster.data, width: raster.width, height: raster.height }, 86);
    return new Blob([encoded.data], { type: 'image/jpeg' });
  } catch { throw invalid(); }
}
