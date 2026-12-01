import type { DrawableImage } from '../core/types';
import { BAYER8, clamp01, coverRect, fitCanvas, hash3, lerp, mulberry32, parseColor, smoothstep, type RGB } from './util';

/** Block sizes (in grid cells) the reveal steps through, coarse -> fine. */
const BLOCKS = [8, 6, 4, 3, 2, 1] as const;

export interface DitherStage {
  /** Index into BLOCKS. */
  block: number;
  /** Quantization levels - 1 (1 = 1-bit). */
  levels: number;
  /** 0..1 share of pixels rendered in color instead of ink/paper tones. */
  color: number;
  /** 0..1 share of blocks visible at all. */
  reveal: number;
}

/**
 * How the image looks at local progress q (0..1). Override via options.stage to restyle the effect.
 * Default: sparse 1-bit blocks -> denser mono -> grayscale -> color dither -> near-full detail.
 */
export function defaultStage(q: number): DitherStage {
  const block = q < 0.3 ? 0 : q < 0.42 ? 1 : q < 0.55 ? 2 : q < 0.68 ? 3 : q < 0.82 ? 4 : 5;
  const levels = q < 0.3 ? 1 : q < 0.55 ? lerp(1, 5, (q - 0.3) / 0.25) : lerp(5, 31, smoothstep(0.55, 0.92, q));
  return {
    block,
    levels,
    color: smoothstep(0.42, 0.74, q),
    reveal: smoothstep(0, 0.2, q),
  };
}

export interface DitherRendererOptions {
  /** CSS px per dither cell at the finest block size. Default 2. */
  pixelSize?: number;
  /** "Ink" for mono/gray stages. Any CSS color. */
  ink?: string;
  /** Background before cells reveal. Any CSS color. */
  paper?: string;
  /** How far regions run ahead/behind each other (0..0.4). Default 0.14. */
  spread?: number;
  /** Progress where the crisp full-res image starts scanning in. Default 0.86. */
  sharpenFrom?: number;
  /** Height in CSS px of the scanline bands during the final sharpen. Default 5. */
  bandHeight?: number;
  stage?: (q: number) => DitherStage;
  /** Cap on devicePixelRatio for the backing canvas. Default 2. */
  maxDpr?: number;
}

export interface DitherRenderer {
  setImage(image: DrawableImage | null, seed?: number): void;
  setColors(ink: string, paper: string): void;
  /** Re-measure the canvas (call on resize). */
  resize(): void;
  /** Draw the image at progress 0..1. */
  render(progress: number): void;
  destroy(): void;
}

export function createDitherRenderer(canvas: HTMLCanvasElement, options: DitherRendererOptions = {}): DitherRenderer {
  const pixelSize = options.pixelSize ?? 2;
  const spread = options.spread ?? 0.14;
  const sharpenFrom = options.sharpenFrom ?? 0.86;
  const bandHeight = options.bandHeight ?? 5;
  const stageFn = options.stage ?? defaultStage;

  const ctx = canvas.getContext('2d')!;
  let ink: RGB = parseColor(options.ink ?? '', [26, 25, 23]);
  let paper: RGB = parseColor(options.paper ?? '', [244, 241, 234]);

  let image: DrawableImage | null = null;
  let seed = 1;
  let cssW = 0;
  let cssH = 0;
  let gw = 0;
  let gh = 0;
  let mips: { w: number; data: Uint8ClampedArray }[] = [];
  let offsets = new Float32Array(0);
  let out: ImageData | null = null;
  /** Luminance range (5th..95th percentile) for contrast-stretching the mono/gray stages. */
  let lumLo = 0;
  let lumScale = 1;
  const grid = document.createElement('canvas');
  const gctx = grid.getContext('2d', { willReadFrequently: true })!;

  // Stage lookup table (256 steps of local progress)
  const LUT = 256;
  const lutBlock = new Uint8Array(LUT);
  const lutLevels = new Float32Array(LUT);
  const lutColor = new Float32Array(LUT);
  const lutReveal = new Float32Array(LUT);
  for (let k = 0; k < LUT; k++) {
    const s = stageFn(k / (LUT - 1));
    lutBlock[k] = Math.max(0, Math.min(BLOCKS.length - 1, s.block | 0));
    lutLevels[k] = Math.max(1, s.levels);
    lutColor[k] = clamp01(s.color);
    lutReveal[k] = clamp01(s.reveal);
  }

  function imgSize(img: DrawableImage) {
    return 'naturalWidth' in img ? { w: img.naturalWidth, h: img.naturalHeight } : { w: img.width, h: img.height };
  }

  function rebuild() {
    mips = [];
    out = null;
    if (!image || gw < 1 || gh < 1) return;
    const { w: iw, h: ih } = imgSize(image);
    if (!iw || !ih) return;
    const r = coverRect(iw, ih, gw, gh);

    // Finest level first, then box-downsample from it for coarser blocks.
    grid.width = gw;
    grid.height = gh;
    gctx.imageSmoothingEnabled = true;
    gctx.imageSmoothingQuality = 'high';
    gctx.drawImage(image, r.sx, r.sy, r.sw, r.sh, 0, 0, gw, gh);
    const base = gctx.getImageData(0, 0, gw, gh).data;
    {
      const hist = new Uint32Array(256);
      for (let i = 0; i < base.length; i += 4) hist[(0.299 * base[i]! + 0.587 * base[i + 1]! + 0.114 * base[i + 2]!) | 0]!++;
      const n = base.length / 4;
      let acc = 0;
      let lo = 0;
      let hi = 255;
      for (let v = 0; v < 256; v++) {
        acc += hist[v]!;
        if (acc < n * 0.05) lo = v;
        if (acc <= n * 0.95) hi = v;
      }
      lumLo = lo / 255;
      lumScale = 1 / Math.max(0.15, (hi - lo) / 255);
    }
    for (const b of BLOCKS) {
      const mw = Math.ceil(gw / b);
      const mh = Math.ceil(gh / b);
      if (b === 1) {
        mips.push({ w: gw, data: base });
        continue;
      }
      const data = new Uint8ClampedArray(mw * mh * 4);
      for (let my = 0; my < mh; my++) {
        for (let mx = 0; mx < mw; mx++) {
          let r0 = 0, g0 = 0, b0 = 0, n = 0;
          const y1 = Math.min(gh, (my + 1) * b);
          const x1 = Math.min(gw, (mx + 1) * b);
          for (let y = my * b; y < y1; y++) {
            for (let x = mx * b; x < x1; x++) {
              const i = (y * gw + x) * 4;
              r0 += base[i]!;
              g0 += base[i + 1]!;
              b0 += base[i + 2]!;
              n++;
            }
          }
          const o = (my * mw + mx) * 4;
          data[o] = r0 / n;
          data[o + 1] = g0 / n;
          data[o + 2] = b0 / n;
          data[o + 3] = 255;
        }
      }
      mips.push({ w: mw, data });
    }

    // Region field: rectangular tiles + horizontal bands + a little smooth noise, so parts of the
    // image resolve ahead of others in blocky, glitchy regions rather than one uniform fade.
    offsets = new Float32Array(gw * gh);
    const rnd = mulberry32(seed);
    const TX = 6;
    const TY = 5;
    const BANDS = 9;
    const tiles = Array.from({ length: TX * TY }, () => rnd());
    const bands = Array.from({ length: BANDS }, () => rnd());
    const LX = 3;
    const LY = 2;
    const lattice = Array.from({ length: (LX + 1) * (LY + 1) }, () => rnd());
    const smooth = (u: number, v: number) => {
      const fx = u * LX;
      const fy = v * LY;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const sx = smoothstep(0, 1, fx - x0);
      const sy = smoothstep(0, 1, fy - y0);
      const at = (x: number, y: number) => lattice[y * (LX + 1) + x]!;
      return lerp(lerp(at(x0, y0), at(x0 + 1, y0), sx), lerp(at(x0, y0 + 1), at(x0 + 1, y0 + 1), sx), sy);
    };
    for (let y = 0; y < gh; y++) {
      const v = (y / gh) * 0.9999;
      const band = bands[(v * BANDS) | 0]!;
      for (let x = 0; x < gw; x++) {
        const u = (x / gw) * 0.9999;
        const tile = tiles[((v * TY) | 0) * TX + ((u * TX) | 0)]!;
        const n = tile * 0.5 + band * 0.3 + smooth(u, v) * 0.2;
        offsets[y * gw + x] = n * 2 - 1;
      }
    }
    out = new ImageData(gw, gh);
  }

  function drawFull(sharp: number) {
    if (!image) return;
    const { w: iw, h: ih } = imgSize(image);
    const r = coverRect(iw, ih, canvas.width, canvas.height);
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    if (sharp >= 1) {
      ctx.drawImage(image, r.sx, r.sy, r.sw, r.sh, 0, 0, canvas.width, canvas.height);
      return;
    }
    // Scanline bands flick in at random until the whole image is crisp.
    const bandPx = Math.max(1, Math.round((bandHeight * canvas.height) / cssH));
    const scaleY = r.sh / canvas.height;
    for (let y = 0, i = 0; y < canvas.height; y += bandPx, i++) {
      if (hash3(i, 7, seed) >= sharp) continue;
      const h = Math.min(bandPx, canvas.height - y);
      ctx.drawImage(image, r.sx, r.sy + y * scaleY, r.sw, h * scaleY, 0, y, canvas.width, h);
    }
  }

  function render(progress: number) {
    const p = clamp01(progress);
    const [pr, pg, pb] = paper;
    if (!image || !out || mips.length === 0) {
      ctx.fillStyle = `rgb(${pr},${pg},${pb})`;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      return;
    }
    const sharp = smoothstep(sharpenFrom, 1, p);
    if (sharp >= 1) return drawFull(1);

    const [ir, ig, ib] = ink;
    const dr = pr - ir;
    const dg = pg - ig;
    const db = pb - ib;
    const px = out.data;
    const a = spread;
    // Front-load the effect so something is visible from the first bytes.
    const pe = 1 - Math.pow(1 - p, 1.8);
    const pp = pe * (1 + 2 * a) - a; // guarantees q<=0 at p=0 and q>=1 at p=1 everywhere

    for (let gy = 0; gy < gh; gy++) {
      for (let gx = 0; gx < gw; gx++) {
        const i = gy * gw + gx;
        const o = i * 4;
        const q = pp + offsets[i]! * a;
        if (q <= 0) {
          px[o] = pr; px[o + 1] = pg; px[o + 2] = pb; px[o + 3] = 255;
          continue;
        }
        const k = q >= 1 ? LUT - 1 : (q * (LUT - 1)) | 0;
        const bi = lutBlock[k]!;
        const b = BLOCKS[bi]!;
        const bx = (gx / b) | 0;
        const by = (gy / b) | 0;
        const rev = lutReveal[k]!;
        if (rev < 1 && hash3(bx, by, b + seed) >= rev) {
          px[o] = pr; px[o + 1] = pg; px[o + 2] = pb; px[o + 3] = 255;
          continue;
        }
        const mip = mips[bi]!;
        const j = (by * mip.w + bx) * 4;
        const r = mip.data[j]! / 255;
        const g = mip.data[j + 1]! / 255;
        const bl = mip.data[j + 2]! / 255;
        const t = BAYER8[((by & 7) << 3) | (bx & 7)]!;
        const useColor = lutColor[k]! > BAYER8[(((by + 3) & 7) << 3) | ((bx + 5) & 7)]!;
        if (useColor) {
          const L = Math.max(lutLevels[k]!, 7);
          px[o] = Math.min(1, Math.floor(r * L + t) / L) * 255;
          px[o + 1] = Math.min(1, Math.floor(g * L + t) / L) * 255;
          px[o + 2] = Math.min(1, Math.floor(bl * L + t) / L) * 255;
        } else {
          const L = lutLevels[k]!;
          const lum = clamp01((0.299 * r + 0.587 * g + 0.114 * bl - lumLo) * lumScale);
          const lq = Math.min(1, Math.floor(lum * L + t) / L);
          px[o] = ir + dr * lq;
          px[o + 1] = ig + dg * lq;
          px[o + 2] = ib + db * lq;
        }
        px[o + 3] = 255;
      }
    }
    gctx.putImageData(out, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(grid, 0, 0, gw, gh, 0, 0, (gw * pixelSize * canvas.width) / cssW, (gh * pixelSize * canvas.height) / cssH);
    if (sharp > 0) drawFull(sharp);
  }

  /** Returns true if the grid size changed (and the image was rebuilt). */
  function resize(): boolean {
    const { w, h } = fitCanvas(canvas, options.maxDpr ?? 2);
    const ngw = Math.ceil(w / pixelSize);
    const ngh = Math.ceil(h / pixelSize);
    const changed = ngw !== gw || ngh !== gh;
    cssW = w;
    cssH = h;
    gw = ngw;
    gh = ngh;
    if (changed) rebuild();
    return changed;
  }

  resize();

  return {
    setImage(img, s) {
      image = img;
      seed = (s ?? Math.floor(Math.random() * 1e9)) >>> 0;
      if (!resize()) rebuild();
    },
    setColors(i, p) {
      ink = parseColor(i, ink);
      paper = parseColor(p, paper);
    },
    resize() {
      resize();
    },
    render,
    destroy() {
      image = null;
      mips = [];
      out = null;
    },
  };
}
