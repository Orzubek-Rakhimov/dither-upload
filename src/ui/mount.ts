import { formatBytes, formatEta, formatProgressBytes, formatSpeed } from '../core/format';
import type { DrawableImage, Uploader, UploaderOptions, UploadState } from '../core/types';
import { createUploader } from '../core/uploader';
import { createBarRenderer } from '../render/bar';
import { createDitherRenderer } from '../render/dither';
import { createHaloRenderer } from '../render/halo';
import { watchTheme } from '../render/util';
import { bindDropzone } from './dropzone';
import { sameEffect, type EffectOptions } from './effect';
import { deriveHint, labelsEn, type Labels } from './labels';
import { createReveal, type RevealFrame } from './reveal';
import { injectStyles } from './styles';

export type { EffectOptions } from './effect';

export interface MountOptions extends Partial<UploaderOptions> {
  /** Reuse an existing headless uploader instead of creating one. */
  uploader?: Uploader;
  labels?: Partial<Labels>;
  effect?: EffectOptions;
  /** Preview aspect ratio, e.g. 16/10 or "4 / 3". */
  aspectRatio?: number | string;
  /** 'auto' follows prefers-reduced-motion. Default 'auto'. */
  reducedMotion?: boolean | 'auto';
  disabled?: boolean;
  /** Extra class on the root element. */
  className?: string;
  /**
   * Cascade layer for the injected stylesheet. Default "components", so Tailwind utilities in
   * `className` win. Use false for unlayered styles (wins over global `button {}` rules, e.g. Bootstrap).
   */
  cssLayer?: string | false;
}

export interface MountedUploader {
  uploader: Uploader;
  element: HTMLElement;
  /** Open the native file picker. */
  open(): void;
  update(options: Partial<MountOptions>): void;
  destroy(): void;
}

export type Phase = 'idle' | 'dragging' | 'invalid' | 'uploading' | 'done' | 'error' | 'leaving';

const ICON_UPLOAD =
  '<svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 10.5V2.5M8 2.5 5 5.5M8 2.5l3 3M3 9.5v2.5a1.5 1.5 0 0 0 1.5 1.5h7A1.5 1.5 0 0 0 13 12V9.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_X =
  '<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 1.5l7 7m0-7l-7 7" stroke="currentColor" stroke-width="1.4" stroke-linecap="round"/></svg>';
const ICON_CHECK =
  '<svg class="du-check" width="11" height="11" viewBox="0 0 12 12" aria-hidden="true"><path d="M2.5 6.5l2.2 2.2L9.5 3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, html?: string): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  return e;
}

/**
 * Render the full uploader UI into `container`.
 * Works in any framework: give it an element, get back an instance to update/destroy.
 */
export function mountUploader(container: HTMLElement, options: MountOptions): MountedUploader {
  let opts: MountOptions = { ...options };
  const ownUploader = !opts.uploader;
  if (!opts.uploader && !opts.transport) throw new Error('dither-upload: `transport` is required');
  const uploader = opts.uploader ?? createUploader(opts as UploaderOptions);

  let labels: Labels = { ...labelsEn, ...opts.labels };
  const reducedMotion = () =>
    opts.reducedMotion === 'auto' || opts.reducedMotion == null
      ? typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches
      : opts.reducedMotion;

  // ---------- DOM ----------
  const root = el('div', `du ${opts.className ?? ''}`.trim());
  root.dataset.phase = 'idle';
  const stage = el('div', 'du-stage');
  const halo = el('canvas', 'du-halo');
  const preview = el('canvas', 'du-preview');
  const zone = el('div', 'du-zone');
  zone.tabIndex = 0;
  zone.setAttribute('role', 'button');
  const icon = el('div', 'du-icon', ICON_UPLOAD);
  const title = el('div', 'du-title');
  const hint = el('div', 'du-hint');
  const or = el('span');
  const browse = el('button', 'du-browse');
  browse.type = 'button';
  const hintText = el('span', 'du-hint-text');
  hint.append(or, ' ', browse, ' · ', hintText);
  zone.append(icon, title, hint);
  const noprev = el('div', 'du-noprev');
  stage.append(halo, preview, zone, noprev);

  const meta = el('div', 'du-meta');
  const metaInner = el('div', 'du-meta-inner');
  const row = el('div', 'du-row');
  const name = el('div', 'du-name');
  const rate = el('div', 'du-rate');
  const removeBtn = el('button', 'du-btn du-remove', ICON_X);
  removeBtn.type = 'button';
  row.append(name, rate, removeBtn);
  const sub = el('div', 'du-sub');
  const subIcon = el('span', '', ICON_CHECK);
  const subText = el('span');
  const retryBtn = el('button', 'du-retry');
  retryBtn.type = 'button';
  retryBtn.hidden = true;
  sub.append(subIcon, subText, retryBtn);
  const barCanvas = el('canvas', 'du-bar');
  metaInner.append(row, sub, barCanvas);
  meta.append(metaInner);

  const live = el('div', 'du-sr');
  live.setAttribute('aria-live', 'polite');
  const input = el('input', 'du-input');
  input.type = 'file';
  root.append(stage, meta, live, input);
  container.append(root);
  injectStyles(root, opts.cssLayer);

  // ---------- renderers ----------
  let effect: EffectOptions = opts.effect ?? {};
  const colors = () => {
    const cs = getComputedStyle(root);
    return {
      ink: effect.ink ?? cs.getPropertyValue('--_ink').trim(),
      paper: effect.paper ?? cs.getPropertyValue('--_paper').trim(),
    };
  };
  const createRenderers = () => {
    const c = colors();
    return {
      dither: createDitherRenderer(preview, { ...effect, ink: c.ink, paper: c.paper }),
      haloR: effect.halo === false ? null : createHaloRenderer(halo, { ink: c.ink, ...effect.halo, reducedMotion: reducedMotion() }),
      bar: createBarRenderer(barCanvas, { ink: c.ink, ...effect.bar }),
    };
  };
  let { dither, haloR, bar } = createRenderers();
  let shownImage: DrawableImage | null = null;

  const reveal = createReveal(uploader, {
    minDuration: effect.minDuration,
    removeDuration: effect.removeDuration,
    reducedMotion: opts.reducedMotion,
  });

  const draw = (f: RevealFrame) => {
    if (f.image !== shownImage) {
      shownImage = f.image;
      dither.setImage(f.image, f.seed);
    }
    dither.render(f.progress);
    bar.render(f.progress);
  };

  const applyColors = () => {
    const c = colors();
    dither.setColors(c.ink, c.paper);
    haloR?.setInk(c.ink);
    bar.setInk(c.ink);
    draw(reveal.get());
  };

  // ---------- state -> DOM ----------
  let phase: Phase = 'idle';
  function computePhase(s: UploadState, f: RevealFrame): Phase {
    if (f.leaving) return 'leaving';
    if (!s.file) return s.dragging ? 'dragging' : 'idle';
    if (s.status === 'error') return s.retryable ? 'error' : s.dragging ? 'dragging' : 'invalid';
    if (s.status === 'success' && f.progress >= 0.999) return 'done';
    return 'uploading';
  }

  let lastLive = '';
  function sync() {
    const s = uploader.getState();
    const f = reveal.get();
    const next = computePhase(s, f);
    if (next !== phase) {
      phase = next;
      root.dataset.phase = phase;
      root.dispatchEvent(new CustomEvent('du-phase', { detail: phase }));
    }
    const hasFile = phase === 'uploading' || phase === 'done' || phase === 'error' || phase === 'leaving';
    root.toggleAttribute('data-has-file', hasFile);
    root.toggleAttribute('data-disabled', !!opts.disabled);
    root.dataset.preview = s.image || f.leaving ? 'image' : s.preview === 'unavailable' ? 'none' : 'pending';

    title.textContent = phase === 'dragging' ? labels.dragTitle : labels.idleTitle;
    or.textContent = labels.or;
    browse.textContent = labels.browse;
    hintText.textContent =
      phase === 'invalid' && s.error ? labels.error(s.error) : (labels.hint ?? deriveHint(opts.accept, opts.maxSize, labels.or));
    zone.setAttribute('aria-label', `${labels.idleTitle}. ${hintText.textContent}`);
    noprev.textContent = labels.previewUnavailable;
    removeBtn.setAttribute('aria-label', phase === 'uploading' ? labels.cancel : labels.remove);
    removeBtn.title = removeBtn.getAttribute('aria-label')!;
    retryBtn.textContent = labels.retry;

    if (hasFile && !f.leaving && s.file) {
      name.textContent = s.file.name;
      name.title = s.file.name;
      const shownLoaded = Math.min(s.total, f.progress * s.total);
      if (phase === 'done') {
        rate.textContent = '';
        const dims = s.width && s.height ? ` · ${s.width} × ${s.height}` : '';
        subText.textContent = `${labels.uploaded} · ${formatBytes(s.total)}${dims}`;
      } else if (phase === 'error') {
        rate.textContent = '';
        subText.textContent = s.error ? labels.error(s.error) : '';
      } else {
        const eta = s.status === 'success' ? '' : formatEta(s.eta);
        rate.textContent = s.speed > 0 ? `${formatSpeed(s.speed)}${eta ? ` · ${labels.left(eta)}` : ''}` : '';
        subText.textContent = formatProgressBytes(shownLoaded, s.total, labels.of);
      }
      retryBtn.hidden = phase !== 'error';
    }

    const announce =
      phase === 'done' ? `${labels.uploaded}: ${s.file?.name ?? ''}` : phase === 'error' || phase === 'invalid' ? (s.error ? labels.error(s.error) : '') : '';
    if (announce !== lastLive) live.textContent = lastLive = announce;
  }

  const unsubscribeReveal = reveal.subscribe((f) => {
    draw(f);
    sync();
  });
  const unsubscribe = uploader.subscribe((s, prev) => {
    if (s.dragging !== prev.dragging) haloR?.setActive(s.dragging && !s.file);
    sync();
  });

  // ---------- input ----------
  const dropzone = bindDropzone(root, uploader, {
    disabled: opts.disabled,
    clickTarget: zone,
    input,
    pointerOrigin: halo,
    onDragPointer: (x, y) => haloR?.setPointer(x, y),
  });
  const onRemove = () => uploader.remove();
  const onRetry = () => void uploader.retry();
  removeBtn.addEventListener('click', onRemove);
  retryBtn.addEventListener('click', onRetry);

  const ro =
    typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => {
          dither.resize();
          haloR?.resize();
          bar.resize();
          draw(reveal.get());
        })
      : null;
  ro?.observe(stage);
  ro?.observe(barCanvas);

  // Light/dark switches (shadcn's `.dark`, next-themes, OS scheme) change the CSS variables;
  // the canvases need to re-read them.
  const unwatchTheme = watchTheme(applyColors);

  const applyLayout = () => {
    if (opts.aspectRatio != null) root.style.setProperty('--du-aspect', String(opts.aspectRatio));
  };
  applyLayout();
  sync();
  dither.render(0);

  return {
    uploader,
    element: root,
    open: dropzone.open,
    update(patch) {
      opts = { ...opts, ...patch };
      if (patch.labels) labels = { ...labelsEn, ...opts.labels };
      const {
        uploader: _u, labels: _l, effect: _e, aspectRatio: _a, reducedMotion: _r, disabled: _d, className: _c, cssLayer: _css,
        ...rest
      } = patch;
      if (Object.keys(rest).length) uploader.setOptions(rest);
      if (patch.className != null) root.className = `du ${patch.className}`.trim();
      if ('disabled' in patch) dropzone.update({ disabled: patch.disabled });
      if (patch.effect !== undefined && !sameEffect(effect, patch.effect ?? {})) {
        // Renderers read their options once, so rebuild them and restore what they were showing.
        effect = patch.effect ?? {};
        haloR?.destroy();
        dither.destroy();
        ({ dither, haloR, bar } = createRenderers());
        shownImage = null; // makes draw() hand the image to the new renderer
        const s = uploader.getState();
        haloR?.setActive(s.dragging && !s.file);
      }
      reveal.setOptions({
        minDuration: effect.minDuration,
        removeDuration: effect.removeDuration,
        reducedMotion: opts.reducedMotion,
      });
      applyLayout();
      applyColors();
      sync();
    },
    destroy() {
      unwatchTheme();
      unsubscribeReveal();
      unsubscribe();
      reveal.destroy();
      dropzone.destroy();
      removeBtn.removeEventListener('click', onRemove);
      retryBtn.removeEventListener('click', onRetry);
      ro?.disconnect();
      haloR?.destroy();
      dither.destroy();
      if (ownUploader) uploader.destroy();
      root.remove();
    },
  };
}
