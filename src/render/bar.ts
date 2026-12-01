import { BAYER8, fitCanvas, parseColor, type RGB } from './util';

export interface BarRendererOptions {
  ink?: string;
  /** Track opacity. Default 0.1. */
  trackOpacity?: number;
  /** Width of the dithered leading edge in CSS px. Default 28. */
  edge?: number;
  /** Dither cell size in CSS px. Default 1. */
  cell?: number;
}

export interface BarRenderer {
  render(progress: number): void;
  setInk(ink: string): void;
  resize(): void;
}

/** Thin progress bar whose leading edge dissolves in an ordered dither. */
export function createBarRenderer(canvas: HTMLCanvasElement, options: BarRendererOptions = {}): BarRenderer {
  const ctx = canvas.getContext('2d')!;
  const trackOpacity = options.trackOpacity ?? 0.1;
  const edge = options.edge ?? 28;
  const cell = options.cell ?? 1;
  let ink: RGB = parseColor(options.ink ?? '', [26, 25, 23]);
  let w = 0, h = 0, dpr = 1;
  let lastP = 0;

  function render(progress: number) {
    lastP = progress;
    const p = Math.max(0, Math.min(1, progress));
    const [r, g, b] = ink;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = `rgba(${r},${g},${b},${trackOpacity})`;
    ctx.fillRect(0, 0, w, h);
    if (p <= 0) return;
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    const end = p * w;
    // At 100% the edge has nowhere to go: draw solid.
    const e = p >= 1 ? 0 : Math.min(edge, end + edge * 0.35);
    const solid = Math.max(0, end - e * 0.65);
    ctx.fillRect(0, 0, solid, h);
    if (e <= 0) return;
    const x1 = Math.min(w, end + e * 0.35);
    const rows = Math.ceil(h / cell);
    for (let x = solid, i = Math.floor(solid / cell); x < x1; x += cell, i++) {
      const density = 1 - (x - solid) / (x1 - solid);
      for (let j = 0; j < rows; j++) {
        if (density > BAYER8[((j & 7) << 3) | (i & 7)]!) ctx.fillRect(x, j * cell, cell, cell);
      }
    }
  }

  function resize() {
    ({ w, h, dpr } = fitCanvas(canvas));
    render(lastP);
  }
  resize();

  return {
    render,
    setInk(c) {
      ink = parseColor(c, ink);
    },
    resize,
  };
}
