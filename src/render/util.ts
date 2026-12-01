export type RGB = [number, number, number];

/** 8x8 ordered-dither (Bayer) thresholds in (0,1). */
export const BAYER8: Float32Array = (() => {
  // Recursive construction: M(2n) = [[4M, 4M+2], [4M+3, 4M+1]]
  let m = [[0]];
  while (m.length < 8) {
    const n = m.length;
    const next: number[][] = Array.from({ length: n * 2 }, () => new Array<number>(n * 2).fill(0));
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        const v = 4 * m[y]![x]!;
        next[y]![x] = v;
        next[y]![x + n] = v + 2;
        next[y + n]![x] = v + 3;
        next[y + n]![x + n] = v + 1;
      }
    m = next;
  }
  const out = new Float32Array(64);
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) out[y * 8 + x] = (m[y]![x]! + 0.5) / 64;
  return out;
})();

/** Fast deterministic hash -> [0,1). */
export function hash3(x: number, y: number, z: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function seedFromString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

export const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

let probe: CanvasRenderingContext2D | null | undefined;
const colorCache = new Map<string, RGB | null>();

/**
 * Resolve any CSS color string to sRGB using the browser itself: the color is painted onto a
 * 1×1 canvas and the pixel read back. Unlike parsing the `fillStyle` string, this handles
 * oklch(), lab(), color(display-p3 …), color-mix() and whatever else the browser understands
 * (Tailwind v4 / shadcn themes are oklch). Fully transparent colors count as "not set".
 */
export function parseColor(input: string, fallback: RGB): RGB {
  const key = input.trim();
  if (!key || typeof document === 'undefined') return fallback;
  if (colorCache.has(key)) return colorCache.get(key) ?? fallback;
  if (probe === undefined) {
    const c = document.createElement('canvas');
    c.width = c.height = 1;
    try {
      probe = c.getContext('2d', { willReadFrequently: true });
    } catch {
      probe = null; // jsdom without the canvas package throws/returns null
    }
  }
  if (!probe) return fallback;

  // Invalid colors leave fillStyle untouched; check against two sentinels so a real
  // color that happens to equal one of them is not mistaken for "invalid".
  const valid = ['#010203', '#040506'].some((sentinel) => {
    probe!.fillStyle = sentinel;
    probe!.fillStyle = key;
    return String(probe!.fillStyle) !== sentinel;
  });
  let rgb: RGB | null = null;
  if (valid) {
    probe.clearRect(0, 0, 1, 1);
    probe.fillRect(0, 0, 1, 1);
    const d = probe.getImageData(0, 0, 1, 1).data;
    if (d[3]! > 0) rgb = [d[0]!, d[1]!, d[2]!];
  }
  if (colorCache.size > 256) colorCache.clear();
  colorCache.set(key, rgb);
  return rgb ?? fallback;
}

/**
 * Track whether `el` is on screen, so off-screen canvases can skip drawing (long galleries).
 * Without IntersectionObserver everything counts as visible. `onShow` fires when it scrolls into view.
 */
export function trackVisibility(el: Element, onShow: () => void): { visible(): boolean; disconnect(): void } {
  if (typeof IntersectionObserver === 'undefined') return { visible: () => true, disconnect() {} };
  let visible = true; // until the first report, draw normally
  const io = new IntersectionObserver(
    (entries) => {
      const now = entries[entries.length - 1]!.isIntersecting;
      if (now && !visible) {
        visible = true;
        onShow();
      } else visible = now;
    },
    { rootMargin: '200px' },
  );
  io.observe(el);
  return { visible: () => visible, disconnect: () => io.disconnect() };
}

/** CSS color of a custom property (or any property) on `el`, or '' when unset. */
export function cssValue(el: Element, prop: string): string {
  return getComputedStyle(el).getPropertyValue(prop).trim();
}

/**
 * Call `onChange` when the page theme likely changed: a class/style/data-theme change on
 * <html> or <body> (next-themes, shadcn's `.dark`), or the OS color scheme flipping.
 */
export function watchTheme(onChange: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  let queued = false;
  const fire = () => {
    if (queued) return;
    queued = true;
    // Next frame, so the new styles have applied before colors are re-read.
    requestAnimationFrame(() => {
      queued = false;
      onChange();
    });
  };
  const mo = typeof MutationObserver !== 'undefined' ? new MutationObserver(fire) : null;
  const opts = { attributes: true, attributeFilter: ['class', 'style', 'data-theme', 'data-mode'] };
  mo?.observe(document.documentElement, opts);
  if (document.body) mo?.observe(document.body, opts);
  const mq = typeof matchMedia !== 'undefined' ? matchMedia('(prefers-color-scheme: dark)') : null;
  mq?.addEventListener?.('change', fire);
  return () => {
    mo?.disconnect();
    mq?.removeEventListener?.('change', fire);
  };
}

/** Size a canvas's backing store to its CSS box × devicePixelRatio. Returns CSS size. */
export function fitCanvas(canvas: HTMLCanvasElement, maxDpr = 2): { w: number; h: number; dpr: number } {
  const rect = canvas.getBoundingClientRect();
  const dpr = Math.min(maxDpr, (typeof window !== 'undefined' && window.devicePixelRatio) || 1);
  const w = Math.max(1, rect.width);
  const h = Math.max(1, rect.height);
  const bw = Math.round(w * dpr);
  const bh = Math.round(h * dpr);
  if (canvas.width !== bw) canvas.width = bw;
  if (canvas.height !== bh) canvas.height = bh;
  return { w, h, dpr };
}

/** Source rect that makes (sw×sh) "object-fit: cover" a (dw×dh) box. */
export function coverRect(sw: number, sh: number, dw: number, dh: number) {
  const s = Math.max(dw / sw, dh / sh);
  const w = dw / s;
  const h = dh / s;
  return { sx: (sw - w) / 2, sy: (sh - h) / 2, sw: w, sh: h };
}
