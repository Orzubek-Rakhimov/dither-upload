import type { DrawableImage } from './types';

export interface DecodeOptions {
  /**
   * Downscale so neither side exceeds this many pixels. Saves a lot of memory when many images
   * are open at once (a 12 MP photo is ~48 MB decoded). `imageSize()` still reports the original size.
   */
  maxDimension?: number;
}

/** Original pixel size of images that were downscaled for preview. */
const originalSize = new WeakMap<object, { width: number; height: number }>();

/**
 * Decode an image file for preview. Returns null when the browser can't decode it
 * (e.g. HEIC outside Safari) — the upload still proceeds, just without the reveal.
 */
export async function decodeImage(file: File, options: DecodeOptions = {}): Promise<DrawableImage | null> {
  if (typeof createImageBitmap === 'function') {
    try {
      const full = await createImageBitmap(file, { imageOrientation: 'from-image' });
      return await shrink(full, options.maxDimension);
    } catch {
      /* try <img> below — older Safari rejects options / some formats */
    }
  }
  if (typeof Image === 'undefined' || typeof URL === 'undefined') return null;
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    await img.decode();
    return img;
  } catch {
    return null;
  } finally {
    URL.revokeObjectURL(url);
  }
}

async function shrink(bitmap: ImageBitmap, max: number | undefined): Promise<ImageBitmap> {
  const { width, height } = bitmap;
  if (!max || (width <= max && height <= max)) return bitmap;
  const scale = max / Math.max(width, height);
  try {
    const small = await createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(width * scale)),
      resizeHeight: Math.max(1, Math.round(height * scale)),
      resizeQuality: 'high',
    });
    bitmap.close();
    originalSize.set(small, { width, height });
    return small;
  } catch {
    return bitmap; // resizing unsupported: keep the full-size one
  }
}

export function imageSize(img: DrawableImage): { width: number; height: number } {
  const original = originalSize.get(img);
  if (original) return original;
  if ('naturalWidth' in img) return { width: img.naturalWidth, height: img.naturalHeight };
  return { width: img.width, height: img.height };
}
