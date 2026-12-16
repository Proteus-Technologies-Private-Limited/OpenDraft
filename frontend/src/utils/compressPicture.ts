/**
 * Shrinking a photo before it is uploaded, when the writer chooses to (#406):
 * fitted inside COMPRESS_MAX_EDGE pixels and saved as JPEG at COMPRESS_QUALITY.
 * A picture with transparency stays PNG, so its clear parts do not turn black.
 * The original is kept whenever compressing would not make it smaller.
 */
import { COMPRESS_MAX_EDGE, COMPRESS_QUALITY, compressedDimensions } from './beatPictures';

function hasTransparency(context: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, width: number, height: number) {
  const data = context.getImageData(0, 0, width, height).data;
  for (let i = 3; i < data.length; i += 4) if (data[i] < 255) return true;
  return false;
}

async function decode(file: Blob): Promise<{ image: CanvasImageSource; width: number; height: number; close: () => void }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(file);
    return { image: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return { image: img, width: img.naturalWidth, height: img.naturalHeight, close: () => {} };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(blob => (blob ? resolve(blob) : reject(new Error('The picture could not be encoded'))), type, quality);
  });
}

/** The photo compressed, or the original when that is no smaller (or it is not a photo a browser can draw). */
export async function compressPicture(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml' || file.type === 'image/gif') return file;
  const decoded = await decode(file);
  try {
    const { width, height } = compressedDimensions(decoded.width, decoded.height, COMPRESS_MAX_EDGE);
    if (!width || !height) return file;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(decoded.image, 0, 0, width, height);
    const keepAlpha = file.type !== 'image/jpeg' && hasTransparency(context, width, height);
    const type = keepAlpha ? 'image/png' : 'image/jpeg';
    const blob = await toBlob(canvas, type, COMPRESS_QUALITY);
    if (blob.size >= file.size) return file;
    const stem = file.name.replace(/\.[^.]+$/, '') || 'picture';
    return new File([blob], `${stem}.${keepAlpha ? 'png' : 'jpg'}`, { type });
  } finally {
    decoded.close();
  }
}
