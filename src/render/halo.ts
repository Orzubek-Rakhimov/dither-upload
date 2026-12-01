import { BAYER8, fitCanvas, parseColor, type RGB } from './util';

export interface HaloRendererOptions {
  /** Grid spacing in CSS px. Default 6. */
  spacing?: number;
  /** Halo radius in CSS px. Default 90. */
  radius?: number;
  /** Size of a halo dot in CSS px. Default 2. */
  dotSize?: number;
  ink?: string;
  /** Opacity of the idle background dot grid (0 to hide). Default 0.12. */
  gridOpacity?: number;
  reducedMotion?: boolean;
}

export interface HaloRenderer {
  /** Pointer in CSS px relative to the canvas. */
  setPointer(x: number, y: number): void;
  setActive(active: boolean): void;
  setInk(ink: string): void;
  resize(): void;
  destroy(): void;
}

/**
 * Dot-matrix background with a dithered "halo" that follows the dragged file.
 * Only animates while something changes.
 */
export function createHaloRenderer(canvas: HTMLCanvasElement, options: HaloRendererOptions = {}): HaloRenderer {
  const spacing = options.spacing ?? 6;
  const radius = options.radius ?? 90;
  const dot = options.dotSize ?? 2;
  const gridOpacity = options.gridOpacity ?? 0.12;
  const reduced = !!options.reducedMotion;
  const ctx = canvas.getContext('2d')!;
  let ink: RGB = parseColor(options.ink ?? '', [26, 25, 23]);
  let w = 0;
  let h = 0;
  let dpr = 1;
  let active = false;
  let intensity = 0;
  let tx = 0, ty = 0, px = 0, py = 0;
  let hasPointer = false;
  let raf = 0;
  let last = 0;

  function draw() {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const [r, g, b] = ink;
    const cols = Math.ceil(w / spacing);
    const rows = Math.ceil(h / spacing);
    const ox = (w - (cols - 1) * spacing) / 2;
    const oy = (h - (rows - 1) * spacing) / 2;

    if (gridOpacity > 0) {
      ctx.fillStyle = `rgba(${r},${g},${b},${gridOpacity})`;
      for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) ctx.fillRect(ox + i * spacing - 0.6, oy + j * spacing - 0.6, 1.2, 1.2);
    }
    if (intensity <= 0.001 || !hasPointer) return;

    const R = radius * (0.55 + 0.45 * intensity);
    ctx.fillStyle = `rgba(${r},${g},${b},${0.9 * intensity})`;
    const i0 = Math.max(0, Math.floor((px - R - ox) / spacing));
    const i1 = Math.min(cols - 1, Math.ceil((px + R - ox) / spacing));
    const j0 = Math.max(0, Math.floor((py - R - oy) / spacing));
    const j1 = Math.min(rows - 1, Math.ceil((py + R - oy) / spacing));
    for (let j = j0; j <= j1; j++) {
      for (let i = i0; i <= i1; i++) {
        const x = ox + i * spacing;
        const y = oy + j * spacing;
        const d = Math.hypot(x - px, y - py) / R;
        if (d >= 1) continue;
        const density = (1 - d * d) * (1 - d * 0.35) * intensity;
        if (density <= BAYER8[((j & 7) << 3) | (i & 7)]!) continue;
        const s = dot * (0.7 + 0.5 * density);
        ctx.fillRect(x - s / 2, y - s / 2, s, s);
      }
    }
  }

  function frame(t: number) {
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
    last = t;
    const target = active ? 1 : 0;
    const k = reduced ? 1 : 1 - Math.exp(-dt / 0.09);
    intensity += (target - intensity) * k;
    px += (tx - px) * (reduced ? 1 : 1 - Math.exp(-dt / 0.05));
    py += (ty - py) * (reduced ? 1 : 1 - Math.exp(-dt / 0.05));
    draw();
    const settled = Math.abs(target - intensity) < 0.002 && Math.abs(tx - px) < 0.3 && Math.abs(ty - py) < 0.3;
    if (settled) {
      intensity = target;
      raf = 0;
      last = 0;
      draw();
    } else raf = requestAnimationFrame(frame);
  }

  const kick = () => {
    if (!raf) raf = requestAnimationFrame(frame);
  };

  function resize() {
    ({ w, h, dpr } = fitCanvas(canvas));
    draw();
  }
  resize();

  return {
    setPointer(x, y) {
      tx = x;
      ty = y;
      if (!hasPointer || intensity < 0.01) {
        px = x;
        py = y;
      }
      hasPointer = true;
      kick();
    },
    setActive(a) {
      if (a === active) return;
      active = a;
      kick();
    },
    setInk(c) {
      ink = parseColor(c, ink);
      draw();
    },
    resize,
    destroy() {
      if (raf) cancelAnimationFrame(raf);
      raf = 0;
    },
  };
}
